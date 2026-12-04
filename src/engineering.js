import {
  getInstalledSystemDefinitions,
  validateShipSystemsState,
  getRepairMaterialCost
} from './ship.js';

/**
 * Engineering presentation adapter — Cargo-coordinated ship.js v3 migration.
 *
 * STAGED REPLACEMENT: use with the matching ship/Cargo/state/navigation/
 * simulation/UI/main files. Do not install into the previous live version.
 *
 * Pure presentation: no initialization, inventory ownership, DOM, timers,
 * listeners, store registration, simulation stepping, or resource deductions.
 * Input is the complete store snapshot {shipSystems, cargo}. Engineering reads
 * only shipSystems: equipment, Engineering fuel, energy, power, and repair-job
 * status. Cargo quantities are deliberately NOT copied or shown here.
 *
 * All equipment orders use ship.js command types. A disabled button is a UI
 * explanation, not authoritative validation; ship.js validates actual commands.
 * uiRenderer.js contract version 1 is unchanged. Later ui.js mounts Cargo's
 * own presentation adapter separately.
 */
export const ENGINEERING_CONTRACT_VERSION=1;
export const ENGINEERING_COMMANDS=Object.freeze({
  SET_SYSTEM_MODE:'ship.setSystemMode',SET_POWER_REQUEST:'ship.setPowerRequest'
});
const definitions=getInstalledSystemDefinitions();
const byID=new Map(definitions.map(d=>[d.id,d]));
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const categoryLabels={
  engineering:'Engineering equipment',propulsion:'Propulsion',command:'Command and computing',
  defense:'Defensive equipment',weapons:'Weapon installations',support:'Ship support',
  'damage-control':'Damage control',science:'Science equipment',operations:'Operations equipment',
  medical:'Medical equipment',security:'Security equipment',emergency:'Emergency equipment'
};
function requireShip(snapshot){
  const s=snapshot?.shipSystems;
  if(!s)throw new Error('Engineering requires the managed shipSystems domain initialized by ship.js.');
  const validation=validateShipSystemsState(s);
  if(validation!==true)throw new Error(String(validation));
  if(s.version!==3)throw new Error('This Engineering adapter requires the Cargo-coordinated ship-systems version 3.');
  return s;
}
function quantity(value){
  if(!finite(value))throw new Error('Engineering presentation received a non-finite quantity.');
  return new Intl.NumberFormat(undefined,{maximumFractionDigits:3}).format(value);
}
function resource(id,label,value,capacity,unit){return {id,type:'resource',label,value,capacity,unit};}
function statusItem(id,label,status){return {id,type:'system',label,status,actions:[]};}
function labelStatus(value){
  const labels={off:'Off',standby:'Standby',running:'Generating',damaged:'Inoperable',
    'eps-unavailable':'EPS unavailable','idle-no-demand':'Idling — no demand',
    'fuel-starved':'Fuel depleted'};
  return labels[value]||String(value??'Awaiting update');
}
function operatingStatus(s,d){
  const x=s.installed[d.id];
  if(d.locked)return 'Captain-disabled';
  if(x.condition<=0)return 'Inoperable';
  if(x.mode!=='active')return x.mode==='standby'?'Standby':'Off';
  if(d.id==='warp-core')return 'Active · '+labelStatus(s.generationStatus?.main);
  if(d.id==='aux-fusion')return 'Active · '+labelStatus(s.generationStatus?.auxiliary);
  if(d.id==='eps')return s.energy.reserve+s.energy.emergency>0||s.power.generated>0
    ?'Active · distribution enabled':'Active · no energy supply';
  return x.deliveredPower+1e-9>=x.requestedPower?'Powered':'Awaiting or short of power';
}
function modeActions(s,d){
  const x=s.installed[d.id];
  return ['active','standby','off'].map(mode=>{
    let reason=null;
    if(d.locked)reason=d.lockReason||'Captain-disabled equipment cannot be enabled.';
    else if(mode==='active'&&x.condition<=0)reason='The installation is inoperable and requires repairs.';
    else if(mode===x.mode)reason='Already in this mode.';
    return {id:'mode-'+mode,label:mode==='active'?'Activate':mode==='standby'?'Standby':'Deactivate',
      command:ENGINEERING_COMMANDS.SET_SYSTEM_MODE,payload:{systemID:d.id,mode},
      enabled:reason===null,reason};
  });
}
function equipment(s,id){
  const d=byID.get(id),x=s.installed[id],actions=modeActions(s,d);
  if(d.nominalPower>0&&!d.locked){
    const already=x.requestedPower===d.nominalPower;
    actions.push({id:'nominal-power',label:'Request nominal power',command:ENGINEERING_COMMANDS.SET_POWER_REQUEST,
      payload:{systemID:id,amount:d.nominalPower},enabled:!already,
      reason:already?'The nominal power request is already set.':null});
  }
  return {id,type:'system',label:d.name,mode:x.mode,status:operatingStatus(s,d),condition:x.condition,
    output:x.deliveredPower,outputUnit:'delivered energy units / second',actions};
}

/** Complete contract-v1 panel for the generic uiRenderer.js renderer. */
export function getEngineeringPanel(snapshot){
  const s=requireShip(snapshot),b=s.balance,r=s.resources;
  const primary=new Set(['warp-core','aux-fusion','eps']);
  const groups=[
    {id:'fuel',label:'Reactor fuel storage',items:[
      resource('antimatter','Antimatter',r.antimatter,b.totalFuelCapacity*.25,'abstract fuel units'),
      resource('deuterium','Deuterium / cryogenic hydrogen',r.deuterium,b.totalFuelCapacity*.75,'abstract fuel units')
    ]},
    {id:'energy',label:'Energy storage',items:[
      resource('eps-energy','EPS operating-energy reserve',s.energy.reserve,s.energy.capacity,'energy units'),
      resource('emergency-energy','Emergency main battery',s.energy.emergency,s.energy.emergencyCapacity,'energy units')
    ]},
    {id:'power-flow',label:'Current power flow',items:[
      statusItem('power-generated','Generation',quantity(s.power.generated)+' energy units / second'),
      statusItem('power-delivered','Equipment delivery',quantity(s.power.delivered)+' energy units / second'),
      statusItem('power-discharged','Storage discharge',quantity(s.power.discharged)+' energy units / second'),
      statusItem('power-unmet','Unmet equipment demand',quantity(s.power.unmet)+' energy units / second')
    ]},
    {id:'generation',label:'Generators and EPS distribution',items:[
      equipment(s,'warp-core'),equipment(s,'aux-fusion'),equipment(s,'eps')
    ]}
  ];
  const categories=new Map();
  for(const d of definitions){
    if(primary.has(d.id))continue;
    if(!categories.has(d.category))categories.set(d.category,[]);
    categories.get(d.category).push(equipment(s,d.id));
  }
  for(const [category,items] of categories)groups.push({id:'installed-'+category,
    label:categoryLabels[category]||category,items});
  const jobs=Object.values(s.repairJobs).filter(job=>job.status!=='completed');
  groups.push({id:'repair-jobs',label:'Repairs',items:jobs.length?jobs.map(job=>({
    id:job.id,type:'system',label:byID.get(job.systemID)?.name||job.systemID,
    status:job.status+' · assignment '+job.assignmentID,
    condition:s.installed[job.systemID].condition,actions:[]
  })):[statusItem('no-active-repairs','Repair jobs','No active or paused repair jobs')]});
  return {
    contractVersion:ENGINEERING_CONTRACT_VERSION,id:'engineering',label:'Engineering',groups,
    integration:{galaxyPropulsionResourcesIntegrated:false,crewAssignmentControlsIntegrated:false,
      combatWorldIntegrated:false,fullExpeditionSaveIntegrated:false},
    notes:[
      'Source: shipSystems. This panel creates no inventory and advances no simulation.',
      'Reactor fuel capacity: 25% antimatter / 75% deuterium. Default provisioning fills both to 98%.',
      'Energy capacity: 85% operating reserve / 15% emergency battery. Both start fully charged unless explicitly provisioned otherwise.',
      'Generators initially start off. Active support equipment draws stored energy until generation is ordered on.',
      'Main generation consumes antimatter and deuterium. Auxiliary fusion consumes deuterium.',
      'Generator production is shown under Current power flow. Output on an equipment card is delivered operating power, not generator production.',
      'An active mode does not guarantee sufficient delivered power. Power requests and delivered power are different quantities.',
      'Storage discharge includes shield-recharge and repair expenditure. Equipment delivery and unmet demand report installed equipment loads, not a complete conservation ledger.',
      'Food, torpedo stocks, and repair-material stocks belong to Cargo. They are not duplicated in Engineering.',
      'The default repair cost is 1.000 material units untrained; 0.850, 0.700, 0.550, 0.400, and 0.250 at skill levels 1–5. Cargo commits the material deduction with the repair order.',
      'Repair assignments must come from the crew roster. This panel does not assign crew or start unsupported repair jobs.',
      'Equipment mode controls do not fire weapons, select targets, or resolve hits.',
      'Galaxy propulsion has not yet been connected to managed fuel or power. There is no legacy flight-fuel meter in this presentation.',
      'Capacities, power, and production rates are abstract game-balance values, not physical measurements.'
    ]
  };
}
export function getEngineeringEventDescription(event){
  const p=event?.payload??{},name=id=>byID.get(id)?.name||String(id??'Unknown installation');
  switch(event?.type){
    case 'ship.systems.initialized':return 'Ship systems initialized.';
    case 'system.mode.changed':return name(p.systemID)+': mode set to '+String(p.mode)+'.';
    case 'power.request.changed':return name(p.systemID)+': power request set to '+quantity(p.amount)+'.';
    case 'generation.status.changed':return name(p.generatorID)+': '+labelStatus(p.status)+'.';
    case 'repair.started':return 'Repair started: '+name(p.systemID)+'.';
    case 'repair.active':return 'Repair resumed: '+name(p.systemID)+'.';
    case 'repair.paused':return 'Repair paused: '+name(p.systemID)+'.';
    case 'repair.completed':return 'Repair completed: '+name(p.systemID)+'.';
    default:return null;
  }
}
/** Pure compatibility helper; the rule remains owned by ship.js. */
export function repairMaterialCost(skillLevel){return getRepairMaterialCost(skillLevel);}

// Explicit compatibility errors, never silent creation of a parallel simulation.
export function createInitialEngineeringState(){
  throw new Error('Standalone Engineering state is retired. Initialize ship systems through ship.js; Cargo owns its supplies.');
}
export function registerEngineering(){
  throw new Error('Do not register a second Engineering domain. initializeShipSystems() registers shipSystems and Cargo.');
}
export function validateEngineeringState(){
  throw new Error('Use validateShipSystemsState() from ship.js for the managed domain.');
}
export function getEngineeringInventory(){
  throw new Error('Inventory presentation moved to getCargoInventory() in cargo.js. Engineering owns reactor fuel and energy only.');
}
