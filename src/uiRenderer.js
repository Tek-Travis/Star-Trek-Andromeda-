/**
 * Generic management-panel renderer.
 * No game rules, global selectors, imports, startup, or galaxy changes.
 *
 * mountManagementPanel(element, {dispatch, onError}) returns:
 *   render(panel)    — accepts Engineering presentation contract version 1
 *   setBusy(bool)   — optional external lock
 *   destroy()       — removes only this renderer's own DOM and styles
 *
 * dispatch receives {type, payload, commandID} and returns (or resolves to)
 * {ok:true,...} or {ok:false,message,...}. Adapt it to store.dispatch().
 * Reuse the same renderer and call render() when presentation data changes.
 * This file does not subscribe to a store or advance the simulation.
 */
export const UI_RENDERER_CONTRACT_VERSION = 1;
let nextInstance = 0;
const finite = value => typeof value==='number' && Number.isFinite(value);
const object = value => value!==null && typeof value==='object' && !Array.isArray(value);
const text = value => value===null||value===undefined?'':String(value);
const clamp = value => Math.max(0,Math.min(1,value));
function copyData(value){
  const seen=new Set();
  function visit(v){
    if(v===null||typeof v==='string'||typeof v==='boolean')return v;
    if(typeof v==='number'){if(!finite(v))throw new Error('Command payload contains a non-finite number.');return v;}
    if(typeof v!=='object'||seen.has(v))throw new Error('Command payload must contain non-circular JSON data.');
    if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw new Error('Command payload must contain plain data.');
    seen.add(v);
    let result;
    if(Array.isArray(v))result=v.map(visit);
    else {result={};for(const key of Object.keys(v)){
      if(['__proto__','prototype','constructor'].includes(key))throw new Error('Reserved command payload key.');
      const d=Object.getOwnPropertyDescriptor(v,key);
      if(!d||!Object.prototype.hasOwnProperty.call(d,'value'))throw new Error('Command payload getters are not allowed.');
      result[key]=visit(v[key]);
    }}
    seen.delete(v);return result;
  }
  return visit(value);
}
function requireID(value,label){if(typeof value!=='string'||!value.trim())throw new Error(`${label} needs a nonempty string ID.`);}
function validatePanel(panel){
  if(!object(panel)||panel.contractVersion!==UI_RENDERER_CONTRACT_VERSION)throw new Error('Unsupported panel contract version.');
  requireID(panel.id,'Panel');if(!Array.isArray(panel.groups))throw new Error('Panel groups must be an array.');
  if(panel.notes!==undefined&&(!Array.isArray(panel.notes)||panel.notes.some(n=>typeof n!=='string')))throw new Error('Panel notes must be strings.');
  const groups=new Set();
  for(const group of panel.groups){
    if(!object(group))throw new Error('Invalid panel group.');requireID(group.id,'Group');
    if(groups.has(group.id))throw new Error('Duplicate group ID.');groups.add(group.id);
    if(!Array.isArray(group.items))throw new Error('Group items must be an array.');
    const items=new Set();
    for(const item of group.items){
      if(!object(item))throw new Error('Invalid panel item.');requireID(item.id,'Item');
      if(items.has(item.id))throw new Error('Duplicate item ID.');items.add(item.id);
      if(!['resource','system'].includes(item.type))throw new Error(`Unsupported widget type: ${text(item.type)}`);
      if(item.type==='resource'&&(!finite(item.value)||!finite(item.capacity)||item.capacity<=0||item.value<0||item.value>item.capacity+1e-7))throw new Error('Resource values must be within a positive capacity.');
      if(item.type==='system'){
        if(item.condition!==undefined&&(!finite(item.condition)||item.condition<0||item.condition>100))throw new Error('System condition must be between 0 and 100.');
        if(item.output!==undefined&&!finite(item.output))throw new Error('System output must be finite.');
        if(item.actions!==undefined&&!Array.isArray(item.actions))throw new Error('System actions must be an array.');
        const actions=new Set();
        for(const action of item.actions??[]){
          if(!object(action))throw new Error('Invalid system action.');requireID(action.id,'Action');requireID(action.command,'Command');
          if(actions.has(action.id))throw new Error('Duplicate action ID.');actions.add(action.id);
          if(action.enabled!==undefined&&typeof action.enabled!=='boolean')throw new Error('Action enabled must be boolean.');
          copyData(action.payload??{});
        }
      }
    }
  }
}
const CSS=`
.gm-panel{color:#dceaf5;font:13px/1.45 system-ui,sans-serif;overflow-wrap:anywhere;color-scheme:dark}
.gm-panel *{box-sizing:border-box}.gm-panel h2,.gm-panel h3,.gm-panel h4{margin:0;font-weight:600}
.gm-panel h2{font-size:17px}.gm-panel h3{font-size:13px;color:#b8cedf;margin:16px 0 7px}
.gm-panel h4{font-size:13px}.gm-panel .gm-card{padding:10px;margin:7px 0;border:1px solid #334959;border-radius:6px;background:#111e29}
.gm-panel .gm-row{display:flex;justify-content:space-between;gap:12px;align-items:baseline;flex-wrap:wrap}
.gm-panel .gm-value{font-variant-numeric:tabular-nums;color:#c4deef}
.gm-panel .gm-meta{font-size:12px;color:#b4c4d0;margin-top:5px}
.gm-panel meter{display:block;width:100%;height:13px;margin:7px 0 3px;accent-color:#77b6db}
.gm-panel .gm-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}
.gm-panel button{font:inherit;color:#dceaf5;background:#21394b;border:1px solid #6388a1;border-radius:4px;padding:6px 10px;cursor:pointer;min-height:34px}
.gm-panel button:hover:not(:disabled){background:#2b4b61}.gm-panel button:focus-visible{outline:2px solid #b6e3ff;outline-offset:3px}
.gm-panel button:disabled{opacity:.5;cursor:default}.gm-panel .gm-reason{margin-top:4px;color:#c8b99c;font-size:12px}
.gm-panel .gm-feedback{min-height:1.5em;margin-top:9px;color:#c4deef}.gm-panel .gm-feedback[data-error=true]{color:#ffbcb4}
.gm-panel .gm-notes{padding-left:18px;font-size:12px;color:#afc1ce}.gm-panel .gm-integration{font-size:12px;color:#c8b99c;margin-top:12px}
`;

export function mountManagementPanel(container,{dispatch=null,onError=null,locale=undefined}={}){
  if(!container||container.nodeType!==1||typeof container.appendChild!=='function')throw new Error('Provide a DOM element as the renderer container.');
  if(dispatch!==null&&typeof dispatch!=='function')throw new Error('dispatch must be a function.');
  if(onError!==null&&typeof onError!=='function')throw new Error('onError must be a function.');
  const doc=container.ownerDocument,instance=`gm-${++nextInstance}`;
  const format=new Intl.NumberFormat(locale,{maximumFractionDigits:3});
  const percent=new Intl.NumberFormat(locale,{maximumFractionDigits:1});
  let dead=false,externalBusy=false,pending=null,currentPanel=null;
  const groupNodes=new Map();
  function el(tag,className='',value=null){const node=doc.createElement(tag);if(className)node.className=className;if(value!==null)node.textContent=text(value);return node;}
  const wrapper=el('div','gm-panel'),style=el('style','',CSS),heading=el('h2'),groupsHost=el('div');
  const integration=el('div','gm-integration'),notes=el('ul','gm-notes'),feedback=el('div','gm-feedback');
  heading.id=instance+'-heading';wrapper.setAttribute('role','region');wrapper.setAttribute('aria-labelledby',heading.id);
  feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');feedback.setAttribute('aria-atomic','true');
  wrapper.append(style,heading,groupsHost,integration,notes,feedback);container.appendChild(wrapper);
  function report(message,error=false){if(dead)return;feedback.textContent=message;feedback.dataset.error=String(error);}
  function fail(error){report(error?.message||text(error)||'The action failed.',true);if(onError){try{onError(error);}catch(callbackError){console.error('Management-panel error callback failed:',callbackError);}}}
  function updateLocks(){
    wrapper.setAttribute('aria-busy',String(Boolean(pending)||externalBusy));
    for(const g of groupNodes.values())for(const record of g.items.values())for(const a of record.actions?.values()??[]){
      a.button.disabled=!dispatch||externalBusy||Boolean(pending)||a.spec.enabled===false;
    }
  }
  async function perform(record){
    if(dead||!dispatch||externalBusy||pending||record.spec.enabled===false)return;
    const spec=record.spec;
    const commandID=globalThis.crypto?.randomUUID?.()||`${instance}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    // Capture once: a concurrent render must not change the submitted command.
    const request={type:spec.command,payload:copyData(spec.payload??{}),commandID};
    pending=commandID;updateLocks();report('Submitting order…');
    try{
      const result=await dispatch(request);
      if(dead)return;
      if(result?.ok!==true)throw new Error(result?.message||'The game did not accept the order.');
      report('Order accepted.');
    }catch(error){if(!dead)fail(error);}
    finally{pending=null;if(!dead)updateLocks();}
  }
  function itemRecord(spec){
    const node=el('article','gm-card'),row=el('div','gm-row'),label=el('h4'),value=el('span','gm-value');
    row.append(label,value);node.append(row);
    const record={node,row,label,value,type:spec.type};
    if(spec.type==='resource'){
      record.meter=el('meter');record.meta=el('div','gm-meta');node.append(record.meter,record.meta);
    }else{
      record.meta=el('div','gm-meta');record.actionsHost=el('div','gm-actions');record.actions=new Map();node.append(record.meta,record.actionsHost);
    }
    return record;
  }
  function updateItem(record,spec){
    record.label.textContent=text(spec.label||spec.id);
    if(spec.type==='resource'){
      const ratio=clamp(spec.value/spec.capacity);
      record.value.textContent=percent.format(ratio*100)+'%';
      record.meter.min=0;record.meter.max=spec.capacity;record.meter.value=spec.value;
      record.meter.setAttribute('aria-label',text(spec.label||spec.id));
      record.meta.textContent=`${format.format(spec.value)} / ${format.format(spec.capacity)}${spec.unit?' '+text(spec.unit):''}`;
      record.meter.setAttribute('aria-valuetext',record.meta.textContent);
      return;
    }
    record.value.textContent=text(spec.status||spec.mode||'');
    const details=[];
    if(spec.mode!==undefined)details.push('Mode: '+text(spec.mode));
    if(spec.condition!==undefined)details.push('Condition: '+percent.format(spec.condition)+'%');
    if(spec.output!==undefined)details.push('Output: '+format.format(spec.output)+(spec.outputUnit?' '+text(spec.outputUnit):''));
    record.meta.textContent=details.join(' · ');
    const retained=new Set();
    for(const action of spec.actions??[]){
      retained.add(action.id);let entry=record.actions.get(action.id);
      if(!entry){
        const host=el('div'),button=el('button'),reason=el('div','gm-reason');button.type='button';
        reason.id=`${instance}-reason-${++nextInstance}`;
        entry={host,button,reason,spec:action};
        button.addEventListener('click',()=>{void perform(entry);});
        host.append(button,reason);record.actions.set(action.id,entry);
      }
      entry.spec=copyData(action);entry.button.textContent=text(action.label||action.id);
      const reason=!dispatch?'Not connected to the game yet.':action.reason?text(action.reason):'';
      entry.reason.textContent=reason;entry.reason.hidden=!reason;
      if(reason){entry.button.title=reason;entry.button.setAttribute('aria-describedby',entry.reason.id);}
      else{entry.button.removeAttribute('title');entry.button.removeAttribute('aria-describedby');}
      record.actionsHost.appendChild(entry.host);
    }
    for(const [id,entry] of record.actions)if(!retained.has(id)){entry.host.remove();record.actions.delete(id);}
  }
  function render(panel){
    if(dead)throw new Error('This management renderer has been destroyed.');
    // Check and copy before altering the currently displayed panel.
    validatePanel(panel);const data=copyData(panel);
    if(currentPanel!==data.id){feedback.textContent='';currentPanel=data.id;}
    heading.textContent=text(data.label||data.id);const retained=new Set();
    for(const group of data.groups){
      retained.add(group.id);let record=groupNodes.get(group.id);
      if(!record){const node=el('section'),title=el('h3'),host=el('div');node.append(title,host);record={node,title,host,items:new Map()};groupNodes.set(group.id,record);}
      record.title.textContent=text(group.label||group.id);const itemIDs=new Set();
      for(const spec of group.items){
        itemIDs.add(spec.id);let item=record.items.get(spec.id);
        if(item&&item.type!==spec.type){item.node.remove();record.items.delete(spec.id);item=null;}
        if(!item){item=itemRecord(spec);record.items.set(spec.id,item);}
        updateItem(item,spec);record.host.appendChild(item.node);
      }
      for(const [id,item] of record.items)if(!itemIDs.has(id)){item.node.remove();record.items.delete(id);}
      groupsHost.appendChild(record.node);
    }
    for(const [id,record] of groupNodes)if(!retained.has(id)){record.node.remove();groupNodes.delete(id);}
    notes.replaceChildren(...(data.notes??[]).map(note=>el('li','',note)));notes.hidden=!notes.childNodes.length;
    const incomplete=object(data.integration)?Object.entries(data.integration).filter(([,enabled])=>enabled===false).map(([key])=>key.replace(/Integrated$/,'').replace(/([A-Z])/g,' $1').trim()):[];
    integration.textContent=incomplete.length?'Not integrated: '+incomplete.join(', ')+'.':'';integration.hidden=!incomplete.length;
    updateLocks();
  }
  return Object.freeze({
    render,
    setBusy(value){if(dead)return;externalBusy=Boolean(value);updateLocks();},
    destroy(){if(dead)return;dead=true;groupNodes.clear();wrapper.remove();}
  });
}
