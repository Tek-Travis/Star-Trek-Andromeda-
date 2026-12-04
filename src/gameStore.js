import { ship as sharedShip } from './state.js';

/**
 * Central state / command / history foundation for Andromeda.
 *
 * IMPORTANT: importing this file does NOT activate it, register gameplay rules,
 * replace state.js, change the galaxy, or migrate existing modules.
 * initializeGameStore() is an explicit integration step. All direct writers to
 * the bound ship must be migrated before activation. Unauthorized changes to
 * that legacy object are detected; they are NOT silently adopted as history.
 *
 * Domain modules supply pure validators, command decisions, and event reducers.
 * They do the math; the store commits the results, orders the records, and
 * notifies readers. UI and scene modules read frozen snapshots and send commands.
 *
 * This is snapshot-backed state with an ordered event history. Continuous events
 * may be marked record:false, so it is NOT a promise of full event-sourced replay.
 * Save recovery uses a COMPLETE snapshot, including simulation time and pending
 * domain jobs stored in state. Restore never reruns commands or plays old shots.
 *
 * External effects use an acknowledgeable outbox. Consumers must deduplicate
 * durable effects by ID: exactly-once external delivery across a crash is not
 * guaranteed by a local JavaScript module. Visual/audio effects should remain
 * transient (the default), and are discarded on restore.
 *
 * No balance settings or resource amounts are invented here.
 */
export const GAME_STORE_SCHEMA_VERSION = 1;
export const GAME_SAVE_FORMAT = 'andromeda-game-save';
const DEFAULT_SAVE_KEY = 'andromeda.game.v1';
const RESERVED = new Set(['__proto__','prototype','constructor']);
const own = (object,key) => Object.prototype.hasOwnProperty.call(object,key);
const finite = value => typeof value==='number' && Number.isFinite(value);
const plain = value => value!==null && typeof value==='object'
  && (Object.getPrototypeOf(value)===Object.prototype || Object.getPrototypeOf(value)===null);

function assertData(value,path='value',ancestors=new Set()) {
  if(value===null || typeof value==='string' || typeof value==='boolean')return;
  if(typeof value==='number'){if(!Number.isFinite(value))throw new Error(`${path}: numbers must be finite.`);return;}
  if(typeof value!=='object')throw new Error(`${path}: use JSON-compatible data, not ${typeof value}.`);
  if(ancestors.has(value))throw new Error(`${path}: circular data is not supported.`);
  if(!Array.isArray(value)&&!plain(value))throw new Error(`${path}: only plain objects and arrays are allowed.`);
  ancestors.add(value);
  if(Array.isArray(value)) {
    for(let i=0;i<value.length;i++)assertData(value[i],`${path}[${i}]`,ancestors);
  } else {
    for(const key of Object.keys(value)){
      if(RESERVED.has(key))throw new Error(`${path}: reserved key ${key}.`);
      const descriptor=Object.getOwnPropertyDescriptor(value,key);
      if(!descriptor || !own(descriptor,'value'))throw new Error(`${path}.${key}: getters/setters are not allowed.`);
      assertData(value[key],`${path}.${key}`,ancestors);
    }
  }
  ancestors.delete(value);
}
function copy(value){assertData(value);return JSON.parse(JSON.stringify(value));}
function freeze(value){if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
function readonly(value){return freeze(copy(value));}
function stable(value){
  if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
  if(plain(value))return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}';
  return JSON.stringify(value);
}
function idPart(value,label){if(typeof value!=='string'||!value.trim()||RESERVED.has(value))throw new Error(`${label} must be a nonempty, non-reserved string.`);return value;}
function uniqueID(){return globalThis.crypto?.randomUUID?.() || `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;}
function rejected(code,message){return {ok:false,code,message};}
function synchronous(value,label){if(value&&typeof value.then==='function')throw new Error(`${label} must be synchronous and side-effect-free.`);return value;}
function validateWith(fn,value,context,label){
  if(!fn)return;
  const answer=synchronous(fn(readonly(value),context),label);
  if(answer!==true){throw new Error(typeof answer==='string'?answer:answer?.message || `${label} rejected the value.`);}
}
function inspectWritableBinding(binding,next){
  if(!plain(binding)||!plain(next))throw new Error('The legacy ship binding and replacement must be plain objects.');
  if(!Object.isExtensible(binding))throw new Error('The legacy ship binding is not extensible.');
  for(const key of Object.keys(binding)){
    const d=Object.getOwnPropertyDescriptor(binding,key);
    if(!d||!own(d,'value')||!d.writable||!d.configurable)throw new Error(`Legacy ship property ${key} must be a writable data property.`);
  }
  assertData(binding,'legacy ship');
}

/**
 * Create an isolated store for testing or an explicitly configured game.
 * Initial state is partitioned into named, plain-data domains. registerDomain()
 * grants one owner/reducer set per domain; registering a second owner is an error.
 */
export function createGameStore({initialState,bindShip=null}={}) {
  if(!plain(initialState))throw new Error('Provide a plain initialState object with named domains.');
  let current=copy(initialState);
  if(bindShip!==null){inspectWritableBinding(bindShip,current.ship);if(stable(bindShip)!==stable(current.ship))throw new Error('Initial ship state must match the live binding.');}
  let boundSignature=bindShip?stable(bindShip):null;
  let timelineID=uniqueID(),revision=0,eventSequence=0,simulationTime=0;
  let history=[],receipts={},outbox=[],transientChanges=false;
  let busy=false,disposed=false,cachedView=null;
  const domains=new Map(),eventTypes=new Map(),commands=new Map(),listeners=new Set();
  const notices=[];let publishing=false;

  function ensure(){if(disposed)throw new Error('This game store has been disposed.');}
  function checkBinding(){
    ensure();
    if(bindShip && stable(bindShip)!==boundSignature)throw new Error('External ship mutation detected. A legacy writer bypassed gameStore.js. Migrate that writer before activating the store.');
  }
  function context(extra={}){return freeze({timelineID,revision,eventSequence,simulationTime,...extra});}
  function view(){if(!cachedView)cachedView=readonly(current);return cachedView;}
  function auditAuthority(){
    let changed=false;
    if(bindShip){try{changed=stable(bindShip)!==boundSignature;}catch{changed=true;}}
    return {active:!disposed,boundLegacyShip:Boolean(bindShip),externalShipMutation:changed,
      registeredDomains:[...domains].map(([name,d])=>({name,owner:d.owner})),
      unregisteredDomains:Object.keys(current).filter(name=>!domains.has(name)),
      note:'Only migrated callers obey this store. Importing it does not migrate or sandbox other modules.'};
  }
  function validateState(candidate){
    assertData(candidate,'game state');
    if(!plain(candidate))throw new Error('State must remain a plain domain object.');
    const expected=Object.keys(current).sort(),actual=Object.keys(candidate).sort();
    if(stable(expected)!==stable(actual))throw new Error('Transactions cannot add or remove root domains.');
    for(const [name,d] of domains)validateWith(d.validate,candidate[name],context(),'Domain '+name);
  }
  function publish(change){
    notices.push(change);
    if(publishing)return;
    publishing=true;
    try{
      while(notices.length){const notice=notices.shift();for(const listener of [...listeners]){
        try{listener(notice);}catch(error){console.error('Game-store subscriber failed:',error);}
      }}
    }finally{publishing=false;}
  }
  function applyEvents(draft,proposals,nextTime){
    if(!Array.isArray(proposals))throw new Error('A decision must return an events array.');
    const committed=[];
    for(const proposal of proposals){
      if(!plain(proposal))throw new Error('Each proposed event must be a plain object.');
      const type=idPart(proposal.type,'Event type'),definition=eventTypes.get(type);
      if(!definition)throw new Error(`No registered reducer for event ${type}.`);
      if(proposal.record!==undefined&&typeof proposal.record!=='boolean')throw new Error('Event record must be true or false.');
      const payload=copy(proposal.payload??{});
      validateWith(definition.validate,payload,context({state:readonly(draft)}),'Event '+type);
      const before=readonly(draft[definition.domain]);
      const next=synchronous(definition.reduce(before,readonly(payload),context({state:readonly(draft),simulationTime:nextTime})),type+' reducer');
      if(next===undefined)throw new Error(`${type} reducer must return its next domain state.`);
      draft[definition.domain]=copy(next);
      committed.push({type,domain:definition.domain,payload,record:proposal.record!==false});
    }
    return committed;
  }
  function prepareEffects(proposals,nextRevision){
    if(!Array.isArray(proposals))throw new Error('Effects must be an array.');
    return proposals.map((effect,index)=>{
      if(!plain(effect))throw new Error('Effect requests must be plain data.');
      idPart(effect.type,'Effect type');
      if(effect.persistent!==undefined&&typeof effect.persistent!=='boolean')throw new Error('Effect persistence must be boolean.');
      return {effectID:`${timelineID}:r${nextRevision}:fx${index+1}`,type:effect.type,
        payload:copy(effect.payload??{}),persistent:effect.persistent===true};
    });
  }
  function commit(draft,proposedEvents,effects,nextTime,commandReceipt=null,kind='command'){
    validateState(draft);checkBinding();
    if(bindShip)inspectWritableBinding(bindShip,draft.ship);
    const nextRevision=revision+1,when=new Date().toISOString();
    const committed=proposedEvents.map((event,index)=>({
      eventID:`${timelineID}:e${eventSequence+index+1}`,sequence:eventSequence+index+1,
      revision:nextRevision,simulationTime:nextTime,recordedAt:when,
      type:event.type,domain:event.domain,payload:copy(event.payload),record:event.record
    }));
    const preparedEffects=prepareEffects(effects,nextRevision);
    const receipt=commandReceipt?{
      ok:true,commandID:commandReceipt.id,revision:nextRevision,
      result:copy(commandReceipt.result??null),eventIDs:committed.map(e=>e.eventID)
    }:null;
    // All validation is complete before the live ship or official ledger changes.
    if(bindShip){
      const replacement=copy(draft.ship);
      for(const key of Object.keys(bindShip))if(!own(replacement,key))delete bindShip[key];
      for(const [key,value] of Object.entries(replacement))Object.defineProperty(bindShip,key,{value,writable:true,enumerable:true,configurable:true});
      boundSignature=stable(bindShip);
    }
    current=draft;revision=nextRevision;simulationTime=nextTime;eventSequence+=committed.length;
    history.push(...committed.filter(event=>event.record));
    if(committed.some(event=>!event.record))transientChanges=true;
    outbox.push(...preparedEffects);cachedView=null;
    if(receipt)receipts['command:'+commandReceipt.id]={signature:commandReceipt.signature,receipt:copy(receipt)};
    return {receipt,notice:freeze({kind,revision,simulationTime,state:view(),events:readonly(committed),effectIDs:preparedEffects.map(e=>e.effectID)})};
  }

  function registerDomain(name,{owner,validate=null,step=null,order=0}={}){
    ensure();if(busy)throw new Error('Cannot register domains during a transaction.');
    idPart(name,'Domain');idPart(owner,'Domain owner');
    if(!own(current,name))throw new Error(`Initial state has no domain ${name}.`);
    if(domains.has(name))throw new Error(`Domain ${name} already has an owner.`);
    if(validate!==null&&typeof validate!=='function')throw new Error('Domain validator must be a function.');
    if(step!==null&&typeof step!=='function')throw new Error('Simulation step must be a function.');
    if(!finite(order))throw new Error('Step order must be finite.');
    validateWith(validate,current[name],context(),'Domain '+name);
    domains.set(name,{owner,validate,step,order});
  }
  function registerEvent(type,{domain,reduce,validate=null}={}){
    ensure();if(busy)throw new Error('Cannot register events during a transaction.');
    idPart(type,'Event type');
    if(!domains.has(domain))throw new Error('Register the event’s domain owner first.');
    if(eventTypes.has(type))throw new Error(`Event ${type} is already registered.`);
    if(typeof reduce!=='function'||(validate!==null&&typeof validate!=='function'))throw new Error('Event reducer/validator is invalid.');
    eventTypes.set(type,{domain,reduce,validate});
  }
  function registerCommand(type,{validate=null,decide}={}){
    ensure();if(busy)throw new Error('Cannot register commands during a transaction.');
    idPart(type,'Command type');if(commands.has(type))throw new Error(`Command ${type} is already registered.`);
    if(typeof decide!=='function'||(validate!==null&&typeof validate!=='function'))throw new Error('Command decision/validator is invalid.');
    commands.set(type,{validate,decide});
  }
  function dispatch({type,payload={},commandID=uniqueID()}={}){
    ensure();if(busy)return rejected('transaction-busy','Nested state changes are not allowed.');
    let publication,result;
    busy=true;
    try{
      checkBinding();idPart(type,'Command type');idPart(commandID,'Command ID');
      const input=copy(payload),signature=stable({type,payload:input}),receiptKey='command:'+commandID;
      if(own(receipts,receiptKey)){
        const old=receipts[receiptKey];
        return old.signature===signature?copy(old.receipt):rejected('command-id-reused','Command ID was reused with different content.');
      }
      const definition=commands.get(type);if(!definition)return rejected('unknown-command',`Unknown command: ${type}`);
      validateWith(definition.validate,input,context({state:view()}),'Command '+type);
      const decision=synchronous(definition.decide(view(),readonly(input),context()),type+' decision');
      if(decision?.ok===false)return rejected(decision.code||'command-rejected',decision.message||'Command rejected.');
      if(!plain(decision))throw new Error('Commands return proposed events, effects, and a result—not mutations.');
      const draft=copy(current),proposals=applyEvents(draft,decision.events??[],simulationTime);
      const transaction=commit(draft,proposals,decision.effects??[],simulationTime,
        {id:commandID,signature,result:decision.result??null},'command');
      result=transaction.receipt;publication=transaction.notice;
    }catch(error){result=rejected('command-failed',error.message||String(error));}
    finally{busy=false;}
    if(publication)publish(publication);return result;
  }
  function step(dt){
    ensure();if(busy)return rejected('transaction-busy','Nested state changes are not allowed.');
    if(!finite(dt)||dt<=0||dt>.25)return rejected('invalid-step','Use a positive simulation step of at most 0.25 seconds.');
    let publication,result;busy=true;
    try{
      checkBinding();const draft=copy(current),nextTime=simulationTime+dt,proposals=[],effects=[];
      const ordered=[...domains].filter(([,d])=>d.step).sort((a,b)=>a[1].order-b[1].order||a[0].localeCompare(b[0]));
      for(const [name,domain] of ordered){
        const decision=synchronous(domain.step(readonly(draft[name]),dt,context({state:readonly(draft),simulationTime:nextTime})),name+' simulation step');
        if(!plain(decision))throw new Error('Simulation steps must return proposed events/effects.');
        const domainEvents=decision.events??[];
        if(!Array.isArray(domainEvents))throw new Error('Simulation events must be an array.');
        for(const event of domainEvents)if(eventTypes.get(event.type)?.domain!==name)throw new Error(`Simulation owner ${name} cannot directly update another domain.`);
        proposals.push(...applyEvents(draft,domainEvents,nextTime));
        if(!Array.isArray(decision.effects??[]))throw new Error('Simulation effects must be an array.');
        effects.push(...(decision.effects??[]));
      }
      const transaction=commit(draft,proposals,effects,nextTime,null,'simulation');
      publication=transaction.notice;result={ok:true,revision,simulationTime};
    }catch(error){result=rejected('step-failed',error.message||String(error));}
    finally{busy=false;}
    if(publication)publish(publication);return result;
  }
  function subscribe(listener,{immediate=false}={}){
    ensure();if(typeof listener!=='function')throw new Error('Subscriber must be a function.');
    listeners.add(listener);
    if(immediate)listener(freeze({kind:'snapshot',revision,simulationTime,state:view(),events:[],effectIDs:[]}));
    return ()=>listeners.delete(listener);
  }
  function createSave(){
    checkBinding();
    return copy({format:GAME_SAVE_FORMAT,schemaVersion:GAME_STORE_SCHEMA_VERSION,
      savedAt:new Date().toISOString(),timelineID,revision,eventSequence,simulationTime,
      state:current,history,commandReceipts:receipts,pendingEffects:outbox,
      recovery:'complete-snapshot',historyContainsAllStateChanges:!transientChanges});
  }
  function restore(save){
    ensure();if(busy)return rejected('transaction-busy','Cannot restore during a transaction.');
    let publication,result;busy=true;
    try{
      checkBinding();const candidate=copy(save);
      if(candidate.format!==GAME_SAVE_FORMAT||candidate.schemaVersion!==GAME_STORE_SCHEMA_VERSION)throw new Error('Unsupported save format/version. Existing state was left unchanged.');
      idPart(candidate.timelineID,'Timeline ID');
      if(!Number.isSafeInteger(candidate.revision)||candidate.revision<0||!Number.isSafeInteger(candidate.eventSequence)||candidate.eventSequence<0||!finite(candidate.simulationTime)||candidate.simulationTime<0)throw new Error('Invalid save counters.');
      if(!Array.isArray(candidate.history)||!plain(candidate.commandReceipts)||!Array.isArray(candidate.pendingEffects)||typeof candidate.historyContainsAllStateChanges!=='boolean')throw new Error('Invalid save history or outbox.');
      validateState(candidate.state);
      let previous=0;const eventIDs=new Set();
      for(const e of candidate.history){
        if(!plain(e)||!Number.isSafeInteger(e.sequence)||e.sequence<=previous||e.sequence>candidate.eventSequence||!Number.isSafeInteger(e.revision)||e.revision<1||e.revision>candidate.revision||typeof e.type!=='string'||typeof e.domain!=='string'||typeof e.eventID!=='string'||eventIDs.has(e.eventID)||!own(candidate.state,e.domain)||e.record!==true||!finite(e.simulationTime)||e.simulationTime<0||e.simulationTime>candidate.simulationTime)throw new Error('Invalid ordered event history.');
        previous=e.sequence;eventIDs.add(e.eventID);
      }
      for(const record of Object.values(candidate.commandReceipts))if(!plain(record)||typeof record.signature!=='string'||!plain(record.receipt)||record.receipt.ok!==true||typeof record.receipt.commandID!=='string'||!Number.isSafeInteger(record.receipt.revision)||record.receipt.revision<1||record.receipt.revision>candidate.revision||!Array.isArray(record.receipt.eventIDs))throw new Error('Invalid command receipts.');
      const effectIDs=new Set();
      for(const e of candidate.pendingEffects){if(!plain(e)||typeof e.effectID!=='string'||effectIDs.has(e.effectID)||typeof e.type!=='string'||typeof e.persistent!=='boolean')throw new Error('Invalid pending effects.');effectIDs.add(e.effectID);}
      if(bindShip){inspectWritableBinding(bindShip,candidate.state.ship);const replacement=copy(candidate.state.ship);for(const key of Object.keys(bindShip))if(!own(replacement,key))delete bindShip[key];for(const [key,value] of Object.entries(replacement))Object.defineProperty(bindShip,key,{value,writable:true,enumerable:true,configurable:true});boundSignature=stable(bindShip);}
      current=candidate.state;timelineID=candidate.timelineID;revision=candidate.revision;
      eventSequence=candidate.eventSequence;simulationTime=candidate.simulationTime;
      history=candidate.history;receipts=candidate.commandReceipts;
      outbox=candidate.pendingEffects.filter(effect=>effect.persistent);
      transientChanges=!candidate.historyContainsAllStateChanges;cachedView=null;
      publication=freeze({kind:'restore',revision,simulationTime,state:view(),events:[],effectIDs:outbox.map(e=>e.effectID)});
      result={ok:true,revision,simulationTime};
    }catch(error){result=rejected('restore-failed',error.message||String(error));}
    finally{busy=false;}
    if(publication)publish(publication);return result;
  }
  function saveToStorage({key=DEFAULT_SAVE_KEY,storage=globalThis.localStorage}={}){
    try{idPart(key,'Save key');if(!storage?.setItem)throw new Error('Browser storage is unavailable.');storage.setItem(key,JSON.stringify(createSave()));return {ok:true,key};}
    catch(error){return rejected('save-failed',error.message||String(error));}
  }
  function loadFromStorage({key=DEFAULT_SAVE_KEY,storage=globalThis.localStorage}={}){
    try{idPart(key,'Save key');if(!storage?.getItem)throw new Error('Browser storage is unavailable.');const raw=storage.getItem(key);if(raw===null)return rejected('save-not-found','No saved game exists at that key.');return restore(JSON.parse(raw));}
    catch(error){return rejected('load-failed',error.message||String(error));}
  }
  return Object.freeze({
    registerDomain,registerEvent,registerCommand,dispatch,step,subscribe,
    getState(){checkBinding();return view();},
    getDomain(name){checkBinding();if(!own(current,name))throw new Error('Unknown domain.');return view()[name];},
    getHistory(){ensure();return readonly(history);},
    getStatus(){ensure();return {timelineID,revision,eventSequence,simulationTime,historyLength:history.length,pendingEffects:outbox.length,historyContainsAllStateChanges:!transientChanges};},
    auditAuthority,createSave,restore,saveToStorage,loadFromStorage,
    peekEffects(){ensure();return readonly(outbox);},
    acknowledgeEffects(ids){ensure();if(busy)throw new Error('Cannot acknowledge effects inside a state transaction.');if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'))throw new Error('Pass an array of effect IDs.');const accepted=new Set(ids),before=outbox.length;outbox=outbox.filter(e=>!accepted.has(e.effectID));return before-outbox.length;},
    dispose(){if(busy)throw new Error('Cannot dispose during a transaction.');disposed=true;listeners.clear();notices.length=0;}
  });
}

// Lazy singleton: no second active ledger is created merely by importing this file.
let activeStore = null;
export function initializeGameStore({initialState=null,bindLegacyShip=true}={}) {
  if(activeStore)throw new Error('The central game store is already initialized.');
  const initial=initialState??{
    ship:copy(sharedShip),
    navigation:{targetID:null,discoveries:[]},
    crew:{roster:[],repairAssignments:[]},
    world:{}
  };
  // Empty roster/world fields are explicit unimplemented data, not generated
  // crew members or imported discoveries. Migrate those domains before use.
  activeStore=createGameStore({initialState:initial,bindShip:bindLegacyShip?sharedShip:null});
  return activeStore;
}
export function getGameStore(){if(!activeStore)throw new Error('Central game store is not initialized.');return activeStore;}
export function isGameStoreInitialized(){return activeStore!==null;}
export function disposeGameStore(){activeStore?.dispose();activeStore=null;}
