import { ship as shipState, TILT_Y } from './state.js';
import { initializeGameStore, getGameStore, isGameStoreInitialized } from './gameStore.js';
import { createInitialCargoState, registerCargo, validateCargoState, planCargoConsumption, planCargoReplenish } from './cargo.js';

/**
 * U.S.S. CAUSALITY — managed ship systems v3, Cargo-coordinated migration.
 *
 * STAGED FILE: install only with the matching state/simulation/navigation/UI/main
 * migration. Startup refuses the old state with fuel/dilithium fields rather
 * than running duplicate food consumption or incompatible resource policies.
 * Old snapshots require explicit migration; no existing state is overwritten.
 *
 * shipSystems owns equipment, hull, Engineering fuel, and energy. cargo owns
 * food, torpedoes, and repair material. There is NO dilithium inventory or gate.
 * The compatibility ship.food getter reads Cargo, never a second quantity.
 * No legacy flight fuel is created. No flight policy is inferred from food.
 *
 * main.js initializes once and calls updateShipSystems(dt) once per running
 * step, separately from galaxy simulation. That advances the store ONCE, hence
 * both registered domains. Never also call store.step() or a Cargo timer.
 *
 * Weapon/repair commands propose ship and Cargo events in one transaction.
 * If any event fails, no ammunition, parts, energy, or ship state is committed.
 * Commands are validated before committing; command IDs deduplicate retries.
 * Shots create effects, not hits. Combat resolves each actual impact once.
 * Roster lookups are injected, synchronous, and read-only; no crew is invented.
 *
 * Continuous updates use complete snapshots. Meaningful log events are retained
 * separately. Compatibility drains do not erase store history. Effects use the
 * acknowledgeable outbox; exactly-once external delivery across crashes is not
 * promised. Full expedition saves, resupply, hazards, and combat-world ownership
 * are not implemented by this file. Importing has no startup side effects.
 */
const FORMAT='causality-ship-systems',VERSION=3,DOMAIN='shipSystems',EPS=1e-9;
const STATE_EVENT='ship.systems.snapshot-updated';
const clone=value=>JSON.parse(JSON.stringify(value));
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const nonnegative=value=>finite(value)&&value>=0;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&(Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null);
const fail=(code,message)=>({ok:false,code,message});
let ownerStore=null,assignmentResolver=null,deliveredEvents=[],projectedHull=null;

export const SHIP_IDENTITY=Object.freeze({
  name:'U.S.S. CAUSALITY',registry:'NCC-965804',decks:4.5,lengthMeters:120,crewComplement:50,
  classification:'Prototype Explorer — Intrepid-inspired experimental science vessel',
  primaryDrive:'Experimental Quantum Trajectory Drive — captain-disabled in Andromeda (ALPHA8978 lockout)',
  operatingDrive:'Emergency class-10 warp drive + Twin fusion impulse engines',
  warpCruiseRating:'Warp 9.9975',injectorManifold:'quadcyclic',
  phaserArrays:6,torpedoLaunchers:3
});
export const DEFAULT_BALANCE=Object.freeze({
  totalFuelCapacity:1000,energyCapacity:850,emergencyCapacity:150,
  maxReserveDischargePerSecond:200,maxEmergencyDischargePerSecond:50,
  epsThroughputPerSecond:160,epsBurstLimit:100,
  mainGenerationPerSecond:100,auxGenerationPerSecond:25,
  mainAntimatterPerEnergy:.0005,mainDeuteriumPerEnergy:.001,auxDeuteriumPerEnergy:.003,
  shieldCapacity:100,shieldRechargePerSecond:3,shieldRechargeEnergyPerPoint:2,
  phaserEnergy:6,phaserDamage:12,phaserRange:1500,phaserCooldown:1,
  torpedoEnergy:15,torpedoDamage:30,torpedoRange:5000,torpedoCooldown:3,
  torpedoArcDegrees:120,repairSecondsPerConditionPoint:2,repairPartsPerJob:1,
  repairEnergyPerSecond:2
});
function def(id,name,category,power=0,mode='off',priority=50,extra={}){
  return {id,name,category,nominalPower:power,initialMode:mode,priority,...extra};
}
const DEFINITIONS=[
  def('warp-core','Operating emergency warp-core assembly','engineering',0,'active',1),
  def('aux-fusion','Auxiliary fusion generators','engineering',0,'active',2),
  def('eps','EPS distribution grid','engineering',0,'active',1),
  def('quantum-trajectory-drive','Quantum Trajectory Drive','propulsion',0,'disabled',90,
    {locked:true,lockReason:'Captain-disabled after arrival in Andromeda: unstable and not trusted.'}),
  def('emergency-warp-drive','Class-10 emergency warp propulsion','propulsion',25),
  def('nacelle-field-generators','Variable-geometry nacelle field generators','propulsion',8),
  def('impulse','Twin fusion impulse engines','propulsion',12),
  def('rcs','Reaction control thrusters','propulsion',3),
  def('navigation','Navigation and course computation','command',2,'active',4),
  def('navigational-deflector','Navigational deflector','propulsion',6),
  def('landing-system','Planetary landing system','support',4),
  def('shields','Deflector shield grid','defense',8,'off',5),
  ...Array.from({length:6},(_,i)=>def(`phaser-${i+1}`,`Type-XII phaser array ${i+1}`,'weapons',2,'off',20)),
  def('torpedo-forward-1','Forward torpedo launcher 1','weapons',2,'off',20,{facing:'forward'}),
  def('torpedo-forward-2','Forward torpedo launcher 2','weapons',2,'off',20,{facing:'forward'}),
  def('torpedo-aft-1','Aft torpedo launcher','weapons',2,'off',20,{facing:'aft'}),
  def('computer','Bio-neural computer and isolinear support','command',3,'active',3),
  def('life-support','Environmental and life-support systems','support',6,'active',1),
  def('inertial-dampeners','Inertial dampeners','support',3,'active',2),
  def('structural-integrity','Structural integrity field','support',3,'active',2),
  def('breach-forcefields','Automatic hull-breach forcefields','damage-control',2,'active',1),
  def('fire-suppression','Automatic fire suppression','damage-control',1,'active',1),
  def('sensors','Long-range and lateral sensor arrays','science',4),
  def('astrometrics','Astrometrics laboratory','science',5),
  def('probe-launcher','Scientific probe launcher','science',2),
  def('communications','Subspace communications and translator','operations',2,'active',4),
  def('medical','Sickbay and medical hologram support','medical',4),
  def('holodecks','Holographic simulation suites','support',8),
  def('transporters','Personnel and cargo transporters','support',8),
  def('tractor-beam','Tractor-beam emitters','support',10),
  def('replicators','Replicator systems','support',6),
  def('recycling','Waste extraction and resource recycling','support',2,'active',6),
  def('internal-security','Internal sensors and security fields','security',2),
  def('shuttlebay','Shuttlebay and auxiliary craft support','support',3),
  def('escape-pods','Escape-pod support systems','emergency',0,'standby',1)
];
const catalog=new Map(DEFINITIONS.map(d=>[d.id,d]));
const LOG_TYPES=[
  'ship.systems.initialized','ship.environment.changed','system.mode.changed','power.request.changed',
  'shields.raised','shields.lowered','shields.power-lost','weapon.phaser.fired','weapon.torpedo.launched',
  'ship.damage.received','damage.incident.reported','hull-breach.contained','hull-breach.containment-lost',
  'fire.automatically-suppressed','repair.started','repair.active','repair.paused','repair.completed','generation.status.changed',
  'cargo.resupplied','fuel.resupplied'
];
export function getInstalledSystemDefinitions(){return clone(DEFINITIONS);}
function requireStore(){
  if(!ownerStore||!isGameStoreInitialized()||getGameStore()!==ownerStore)throw new Error('Call initializeShipSystems() before using ship systems.');return ownerStore;
}
function state(){return requireStore().getDomain(DOMAIN);}
function checkProjection(){
  if(projectedHull!==null&&shipState.hull!==projectedHull)throw new Error('A legacy hull writer bypassed ship.js. Route damage through applyIncomingDamage().');
}
function project(s){shipState.hull=s.hull;projectedHull=s.hull;}
function emit(s,type,data={}){
  const actionID=`${s.instanceID}:${++s.sequence}`;
  s._events.push({type,payload:{actionID,...clone(data)}});return {actionID};
}
function operable(s,id){return Boolean(s.installed[id]&&s.installed[id].condition>0&&!catalog.get(id)?.locked);}
function powered(s,id){const x=s.installed[id];return operable(s,id)&&x.mode==='active'&&x.deliveredPower+EPS>=x.requestedPower;}
function spendBurst(s,cost){
  if(!powered(s,'eps'))return fail('eps-offline','EPS distribution is unavailable.');
  if(cost>s.balance.epsBurstLimit*s.installed.eps.condition/100+EPS)return fail('eps-limit','The action exceeds the EPS burst-transfer limit.');
  if(s.energy.reserve+EPS<cost)return fail('energy-low','Insufficient stored energy.');
  s.energy.reserve=Math.max(0,s.energy.reserve-cost);return {ok:true};
}
export function validateShipSystemsState(s){
  if(!plain(s)||s.format!==FORMAT||s.version!==VERSION||typeof s.instanceID!=='string')return 'Unsupported ship-systems state.';
  if(!nonnegative(s.time)||!Number.isSafeInteger(s.sequence)||s.sequence<0||!finite(s.hull)||s.hull<0||s.hull>100)return 'Invalid ship time, sequence, or hull.';
  const b=s.balance;
  if(!plain(b)||Object.keys(b).length!==Object.keys(DEFAULT_BALANCE).length)return 'Invalid balance settings.';
  for(const k of Object.keys(DEFAULT_BALANCE))if(!nonnegative(b[k]))return 'Invalid balance setting: '+k;
  if(b.totalFuelCapacity<=0||b.energyCapacity<=0||b.emergencyCapacity<=0||b.repairSecondsPerConditionPoint<=0||b.torpedoArcDegrees>360)return 'Invalid capacities, repair rate, or firing arc.';
  if(Math.abs(b.energyCapacity/(b.energyCapacity+b.emergencyCapacity)-.85)>EPS)return 'Energy capacity must retain the approved 85% / 15% split.';
  if(!plain(s.resources)||Object.keys(s.resources).length!==2||!nonnegative(s.resources.antimatter)||!nonnegative(s.resources.deuterium)||s.resources.antimatter>b.totalFuelCapacity*.25+EPS||s.resources.deuterium>b.totalFuelCapacity*.75+EPS)return 'Engineering fuel state is invalid or contains retired/Cargo resources.';
  const e=s.energy;
  if(!plain(e)||!nonnegative(e.reserve)||e.reserve>b.energyCapacity+EPS||!nonnegative(e.emergency)||e.emergency>b.emergencyCapacity+EPS||e.capacity!==b.energyCapacity||e.emergencyCapacity!==b.emergencyCapacity)return 'Invalid energy reserves.';
  if(!plain(s.installed)||Object.keys(s.installed).length!==DEFINITIONS.length)return 'Installed-system catalog mismatch.';
  for(const d of DEFINITIONS){const x=s.installed[d.id];
    if(!plain(x)||!finite(x.condition)||x.condition<0||x.condition>100||!['off','standby','active','disabled'].includes(x.mode)||!nonnegative(x.requestedPower)||!nonnegative(x.deliveredPower)||!nonnegative(x.cooldownRemaining)||!Array.isArray(x.faults))return 'Invalid installed system: '+d.id;
    if(d.locked&&(x.mode!=='disabled'||x.requestedPower!==0))return 'Captain-disabled drive cannot be enabled.';
    if(x.mode==='active'&&x.requestedPower<d.nominalPower)return 'Power request below operating minimum.';
  }
  if(!['galaxy','solar-system'].includes(s.environment)||!plain(s.shields)||typeof s.shields.raised!=='boolean'||!nonnegative(s.shields.charge)||s.shields.capacity!==b.shieldCapacity||s.shields.charge>s.shields.capacity+EPS)return 'Invalid environment or shields.';
  if(!plain(s.power)||!plain(s.generationStatus)||!plain(s.incidents)||!plain(s.repairJobs)||!plain(s.processedImpacts))return 'Missing ship accounting or jobs.';
  for(const k of ['generated','delivered','discharged','unmet'])if(!nonnegative(s.power[k]))return 'Invalid power accounting.';
  for(const [key,j] of Object.entries(s.repairJobs))if(!plain(j)||j.id!==key||!catalog.has(j.systemID)||typeof j.assignmentID!=='string'||!['active','paused','completed'].includes(j.status)||!nonnegative(j.progressSeconds)||!Number.isSafeInteger(j.materialSubunits)||j.materialSubunits<0)return 'Invalid repair job.';
  return true;
}
function consumeCargo(s,itemID,amount,reason){
  const planned=planCargoConsumption(s._cargo,{itemID,amount,reason});
  if(!planned.ok)return planned;
  // Private planning budget only; the official Cargo change is its own event.
  s._cargo.items[itemID].amount-=amount;s._cargoEvents.push(planned.event);return {ok:true};
}
function proposal(root,action){
  if(validateCargoState(root.cargo)!==true)throw new Error('A compatible Cargo domain is required.');
  const next=clone(root[DOMAIN]);next._events=[];next._effects=[];next._cargoEvents=[];next._cargo=clone(root.cargo);
  const result=action(next);if(result?.ok===false)return result;
  const log=next._events,effects=next._effects,cargoEvents=next._cargoEvents;
  delete next._events;delete next._effects;delete next._cargoEvents;delete next._cargo;
  const valid=validateShipSystemsState(next);if(valid!==true)throw new Error(String(valid));
  const events=[{type:STATE_EVENT,payload:{state:next},record:false},...cargoEvents,...log];
  const outcome=clone(result??{ok:true});
  if(outcome.actionID){
    const index=events.findIndex(event=>event.payload?.actionID===outcome.actionID);
    if(index>=0)outcome.eventIndex=index;
  }
  return {events,effects,result:outcome};
}
function dispatch(type,payload,commandID){
  const store=requireStore();
  if(commandID!==undefined&&(typeof commandID!=='string'||!commandID.trim()))return fail('command-id','Command ID must be a nonempty string.');
  const receipt=store.dispatch({type,payload,commandID});if(!receipt.ok)return receipt;
  const result=clone(receipt.result??{ok:true});
  if(Number.isInteger(result.eventIndex))result.eventID=receipt.eventIDs[result.eventIndex];
  delete result.eventIndex;return result;
}
function assignment(assignmentID,systemID){
  if(!assignmentResolver)return null;
  try{const a=assignmentResolver(assignmentID),level=a?.skillLevel??0;
    if(a?.active!==true||a.jobType!=='repair'||a.systemID!==systemID||!Number.isInteger(level)||level<0||level>5)return null;
    return {skillLevel:level};
  }catch{return null;}
}
export function getRepairMaterialCost(skillLevel=0,partsPerJob=1){
  if(!Number.isInteger(skillLevel)||skillLevel<0||skillLevel>5||!nonnegative(partsPerJob)||!Number.isSafeInteger(Math.round(partsPerJob*1000))||Math.abs(partsPerJob*1000-Math.round(partsPerJob*1000))>1e-7)throw new Error('Use skill level 0–5 and material quantities in thousandths.');
  const subunits=Math.ceil(Math.round(partsPerJob*1000)*(100-15*skillLevel)/100);
  return {skillLevel,discountPercent:15*skillLevel,subunits,materialUnits:subunits/1000};
}

export function initializeShipSystems(options={}){
  if(ownerStore){requireStore();return getShipSystemsSnapshot();}
  if(isGameStoreInitialized())throw new Error('A central store already exists. Explicit migration is required; no state was overwritten.');
  if('fuel' in shipState||'dilithium' in shipState)throw new Error('Cargo migration is incomplete: install the coordinated state.js, simulation.js, navigation.js, Engineering/UI, and main.js replacements before restarting. Legacy fuel/dilithium fields remain.');
  if(shipState.systems!==null&&shipState.systems!==undefined)throw new Error('Existing unmanaged ship state requires explicit migration. No state was overwritten.');
  for(const key of ['systems','food']){
    const d=Object.getOwnPropertyDescriptor(shipState,key);
    if(d&&!d.configurable)throw new Error('ship.'+key+' must be configurable for its read-only view.');
    if(!d&&!Object.isExtensible(shipState))throw new Error('The legacy ship object cannot accept a compatibility view.');
  }
  if(!plain(options))throw new Error('Ship initialization options must be a plain object.');
  for(const k of Object.keys(options))if(!['balance','resources','energyReserve','emergencyReserve','foodPercent'].includes(k))throw new Error('Unknown initialization option: '+k);
  if(options.balance!==undefined&&!plain(options.balance))throw new Error('Balance overrides must be a plain object.');
  if(options.resources!==undefined&&!plain(options.resources))throw new Error('Resource overrides must be a plain object.');
  const b={...DEFAULT_BALANCE};
  for(const [k,v] of Object.entries(options.balance??{})){if(!own(b,k)||!nonnegative(v))throw new Error('Invalid balance setting: '+k);b[k]=v;}
  const provision={antimatter:b.totalFuelCapacity*.25*.98,deuterium:b.totalFuelCapacity*.75*.98,
    repairParts:100,class7Torpedoes:50};
  for(const [k,v] of Object.entries(options.resources??{})){if(!own(provision,k)||!nonnegative(v))throw new Error('Invalid or retired resource stock: '+k);provision[k]=v;}
  const cargo=createInitialCargoState({foodPercent:options.foodPercent??(finite(shipState.food)?shipState.food:100),
    class7Torpedoes:provision.class7Torpedoes,repairMaterialUnits:provision.repairParts});
  const installed=Object.fromEntries(DEFINITIONS.map(d=>[d.id,{condition:100,mode:d.initialMode,
    requestedPower:d.initialMode==='active'?d.nominalPower:0,deliveredPower:0,cooldownRemaining:0,faults:[]}]));
  const initial={format:FORMAT,version:VERSION,
    instanceID:`${SHIP_IDENTITY.registry}:${globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)}`,
    identity:clone(SHIP_IDENTITY),initialized:false,time:0,sequence:0,environment:'galaxy',
    hull:finite(shipState.hull)?shipState.hull:100,balance:b,
    resources:{antimatter:provision.antimatter,deuterium:provision.deuterium},installed,
    energy:{reserve:options.energyReserve??b.energyCapacity,emergency:options.emergencyReserve??b.emergencyCapacity,
      capacity:b.energyCapacity,emergencyCapacity:b.emergencyCapacity},
    power:{generated:0,delivered:0,discharged:0,unmet:0},generationStatus:{main:'idle-no-demand',auxiliary:'idle-no-demand'},
    shields:{raised:false,charge:0,capacity:b.shieldCapacity},incidents:{},repairJobs:{},processedImpacts:{}};
  const valid=validateShipSystemsState(initial);if(valid!==true)throw new Error(String(valid));
  ownerStore=initializeGameStore({initialState:{shipSystems:initial,cargo},bindLegacyShip:false});
  ownerStore.registerDomain(DOMAIN,{
    owner:'ship.js',validate:validateShipSystemsState,order:10,
    step:(_s,dt,context)=>{
      checkProjection();const decision=proposal(context.state,s=>{advanceSystems(s,dt);return {ok:true};});
      if(decision.ok===false)throw new Error(decision.message);
      return {events:decision.events,effects:decision.effects};
    }
  });
  ownerStore.registerEvent(STATE_EVENT,{domain:DOMAIN,
    validate:p=>p&&validateShipSystemsState(p.state)===true?true:'Invalid proposed ship-system state.',
    reduce:(_s,p)=>p.state});
  for(const type of LOG_TYPES)ownerStore.registerEvent(type,{domain:DOMAIN,reduce:s=>s});
  registerCargo(ownerStore);
  for(const [type,action] of Object.entries(ACTIONS))ownerStore.registerCommand(type,{
    decide:(root,p)=>{checkProjection();return proposal(root,s=>action(s,p));}
  });
  ownerStore.subscribe(change=>{
    const s=change.state?.shipSystems;if(!s)return;project(s);
    if(change.kind==='restore'){deliveredEvents=[];return;}
    for(const event of change.events??[])if(event.domain===DOMAIN&&event.record!==false)deliveredEvents.push({
      ...clone(event.payload),eventID:event.eventID,sequence:event.sequence,type:event.type,
      simulationTime:event.simulationTime,recordedAt:event.recordedAt
    });
  });
  Object.defineProperty(shipState,'systems',{configurable:true,enumerable:true,get:()=>state(),
    set(){throw new Error('ship.systems is read-only. Use ship.js commands.');}});
  Object.defineProperty(shipState,'food',{configurable:true,enumerable:true,
    get:()=>requireStore().getDomain('cargo').items.food.amount,
    set(){throw new Error('ship.food is a read-only Cargo view. Remove legacy food consumption; Cargo owns it.');}});
  project(initial);
  const started=dispatch('ship.initialize',{},'ship-initialization:'+initial.instanceID);
  if(!started.ok)throw new Error(started.message);
  return getShipSystemsSnapshot();
}
export function getShipSystemsSnapshot(){return clone(state());}
export function getCargoSnapshot(){return clone(requireStore().getDomain('cargo'));}
export function getShipStore(){return requireStore();}
export function isShipSystemsInitialized(){return Boolean(ownerStore&&isGameStoreInitialized()&&getGameStore()===ownerStore);}
export function setShipEnvironment(environment,commandID){return dispatch('ship.setEnvironment',{environment:environment??null},commandID);}
export function setSystemMode(systemID,mode,commandID){return dispatch('ship.setSystemMode',{systemID:systemID??null,mode:mode??null},commandID);}
export function setPowerRequest(systemID,amount,commandID){return dispatch('ship.setPowerRequest',{systemID:systemID??null,amount:amount??null},commandID);}
export function setShieldsRaised(raised,commandID){return dispatch('ship.setShieldsRaised',{raised:raised??null},commandID);}
export function firePhasers({arrayID='phaser-1',target=null,commandID}={}){return dispatch('ship.firePhasers',{arrayID,target},commandID);}
export function fireTorpedo({launcherID='torpedo-forward-1',target=null,commandID}={}){return dispatch('ship.fireTorpedo',{launcherID,target},commandID);}
export function applyIncomingDamage({impactID=null,amount=null,systemID=null,bypassShields=false,internalOnly=false}={}){
  return dispatch('ship.applyIncomingDamage',{impactID,amount,systemID,bypassShields:Boolean(bypassShields),internalOnly:Boolean(internalOnly)},typeof impactID==='string'?'ship-impact:'+impactID:undefined);
}
export function reportDamageIncident({incidentID=null,type=null,deck=null,location=''}={}){
  return dispatch('ship.reportDamageIncident',{incidentID,type,deck,location:String(location)});
}
export function connectCrewRepairRoster(resolver){
  if(resolver!==null&&typeof resolver!=='function')throw new Error('Crew assignment resolver must be a function or null.');assignmentResolver=resolver;
}
export function startSystemRepair({systemID=null,assignmentID=null,commandID}={}){
  return dispatch('ship.startRepair',{systemID,assignmentID},commandID);
}
export function resupplyCargo({itemID=null,amount=null,reason='Trade resupply',commandID}={}){
  return dispatch('ship.resupplyCargo',{itemID,amount,reason:String(reason||'Trade resupply')},commandID);
}
export function resupplyFuel({antimatter=0,deuterium=0,reason='Fuel resupply',commandID}={}){
  return dispatch('ship.resupplyFuel',{antimatter,deuterium,reason:String(reason||'Fuel resupply')},commandID);
}
export function updateShipSystems(dt){
  const store=requireStore();if(!finite(dt)||dt<=0)return getShipSystemsSnapshot();
  if(dt>.25)throw new Error('Ship-system updates require steps of 0.25 seconds or less.');
  const result=store.step(dt);if(!result.ok)throw new Error(result.message);
  const s=state();return {time:s.time,power:clone(s.power),energy:clone(s.energy)};
}
export function drainShipEvents(){requireStore();const out=deliveredEvents;deliveredEvents=[];return clone(out);}
export function drainShipEffects(){
  const store=requireStore(),effects=store.peekEffects().filter(e=>e.type.startsWith('ship.effect.'));
  const out=effects.map(e=>({...clone(e.payload),effectID:e.effectID}));store.acknowledgeEffects(effects.map(e=>e.effectID));return out;
}
function targetCheck(s,target,range){
  if(s.environment!=='solar-system')return fail('combat-location','Weapons are restricted to solar-system combat.');
  if(!target||typeof target.id!=='string'||!target.id||!finite(target.x)||!finite(target.y)||target.hostile!==true||target.destroyed===true)return fail('target','A valid, living hostile target is required.');
  if(!finite(shipState.x)||!finite(shipState.y))return fail('position','Ship position is invalid.');
  if(Math.hypot(target.x-shipState.x,target.y-shipState.y)>range)return fail('range','Target is out of range.');return {ok:true};
}
function weapon(s,p,torpedo){
  const id=torpedo?p.launcherID:p.arrayID,d=catalog.get(id),b=s.balance;
  if(torpedo?!d?.facing:!/^phaser-[1-6]$/.test(id))return fail('weapon','Unknown weapon installation.');
  const checked=targetCheck(s,p.target,torpedo?b.torpedoRange:b.phaserRange);if(!checked.ok)return checked;
  if(!powered(s,id))return fail('weapon-offline','The weapon is not operational and powered.');
  if(s.installed[id].cooldownRemaining>0)return fail('cooldown','The weapon is not ready.');
  if(torpedo){
    if(s._cargo.items.class7Torpedoes.amount<1)return fail('ammunition','No Class 7 photon torpedoes remain.');
    if(!finite(shipState.angle)||!finite(TILT_Y)||TILT_Y<=0)return fail('heading','Ship heading is invalid.');
    const dx=p.target.x-shipState.x,dy=p.target.y-shipState.y,length=Math.hypot(dx,dy);
    const hx=Math.cos(shipState.angle),hy=Math.sin(shipState.angle)/TILT_Y;
    const dot=length>EPS?(d.facing==='aft'?-1:1)*(dx*hx+dy*hy)/(length*Math.hypot(hx,hy)):1;
    if(dot<Math.cos(b.torpedoArcDegrees/2*Math.PI/180))return fail('firing-arc','Target is outside this launcher’s firing arc.');
  }
  const cost=torpedo?b.torpedoEnergy:b.phaserEnergy,paid=spendBurst(s,cost);if(!paid.ok)return paid;
  if(torpedo){const spent=consumeCargo(s,'class7Torpedoes',1,'weapon launch: '+id);if(!spent.ok)return spent;}
  s.installed[id].cooldownRemaining=torpedo?b.torpedoCooldown:b.phaserCooldown;
  const fired=emit(s,torpedo?'weapon.torpedo.launched':'weapon.phaser.fired',{
    systemID:id,targetID:p.target.id,energySpent:cost,...(torpedo?{ammunition:'class7Torpedoes',ammunitionSpent:1}:{})
  });
  s._effects.push({type:'ship.effect.'+(torpedo?'torpedo-launch':'phaser-shot'),persistent:false,payload:{
    type:torpedo?'torpedo-launch':'phaser-shot',sourceActionID:fired.actionID,systemID:id,targetID:p.target.id,
    origin:{x:shipState.x,y:shipState.y},aim:{x:p.target.x,y:p.target.y},potentialDamage:torpedo?b.torpedoDamage:b.phaserDamage
  }});
  return {ok:true,actionID:fired.actionID,energySpent:cost,...(torpedo?{ammunitionSpent:1}:{})};
}
const ACTIONS={
  'ship.initialize':s=>{if(!s.initialized){s.initialized=true;emit(s,'ship.systems.initialized',{identity:s.identity});}return {ok:true};},
  'ship.setEnvironment':(s,p)=>{
    if(!['galaxy','solar-system'].includes(p.environment))return fail('environment','Unsupported flight environment.');
    if(s.environment!==p.environment){s.environment=p.environment;emit(s,'ship.environment.changed',{environment:p.environment});}return {ok:true,environment:p.environment};
  },
  'ship.setSystemMode':(s,p)=>{
    const d=catalog.get(p.systemID),x=s.installed[p.systemID];if(!d||!x)return fail('system','Unknown system.');
    if(d.locked)return fail('captain-disabled',d.lockReason);
    if(!['off','standby','active'].includes(p.mode))return fail('mode','Unsupported operating mode.');
    if(p.mode==='active'&&!operable(s,p.systemID))return fail('damaged','The system is inoperable.');
    if(x.mode===p.mode)return {ok:true,systemID:p.systemID,mode:p.mode};
    x.mode=p.mode;x.requestedPower=p.mode==='active'?d.nominalPower:0;x.deliveredPower=0;
    if(p.systemID==='shields'&&p.mode!=='active')s.shields.raised=false;
    emit(s,'system.mode.changed',{systemID:p.systemID,mode:p.mode});return {ok:true,systemID:p.systemID,mode:p.mode};
  },
  'ship.setPowerRequest':(s,p)=>{
    const d=catalog.get(p.systemID);if(!d)return fail('system','Unknown system.');if(d.locked)return fail('captain-disabled',d.lockReason);
    if(!nonnegative(p.amount))return fail('power','Power request must be finite and nonnegative.');
    if(s.installed[p.systemID].mode==='active'&&p.amount<d.nominalPower)return fail('minimum-power','Request is below the operating requirement.');
    s.installed[p.systemID].requestedPower=p.amount;emit(s,'power.request.changed',{systemID:p.systemID,amount:p.amount});return {ok:true};
  },
  'ship.setShieldsRaised':(s,p)=>{
    if(typeof p.raised!=='boolean')return fail('shield-order','Raised must be true or false.');
    if(p.raised&&!powered(s,'shields'))return fail('shields-offline','Activate and power the shield grid first.');
    if(s.shields.raised!==p.raised){s.shields.raised=p.raised;emit(s,p.raised?'shields.raised':'shields.lowered');}return {ok:true,raised:p.raised};
  },
  'ship.firePhasers':(s,p)=>weapon(s,p,false),
  'ship.fireTorpedo':(s,p)=>weapon(s,p,true),
  'ship.applyIncomingDamage':(s,p)=>{
    if(typeof p.impactID!=='string'||!p.impactID||!nonnegative(p.amount))return fail('impact','An impact ID and nonnegative damage are required.');
    if(p.systemID!==null&&!catalog.has(p.systemID))return fail('system','Unknown impacted system.');
    const key='impact:'+p.impactID,signature=JSON.stringify({amount:p.amount,systemID:p.systemID,bypassShields:Boolean(p.bypassShields),internalOnly:Boolean(p.internalOnly)});
    if(own(s.processedImpacts,key)){const old=s.processedImpacts[key];return old.signature===signature?clone(old.result):fail('impact-reused','Impact ID was reused for different damage.');}
    const bypass=Boolean(p.bypassShields||p.internalOnly);
    const absorbed=!bypass&&s.shields.raised&&powered(s,'shields')?Math.min(p.amount,s.shields.charge):0;
    s.shields.charge-=absorbed;const remaining=p.amount-absorbed;
    const hullDamage=p.internalOnly?0:remaining;
    s.hull=clamp(s.hull-hullDamage,0,100);
    if(p.systemID&&remaining>0){const x=s.installed[p.systemID];x.condition=clamp(x.condition-remaining,0,100);if(x.condition===0){x.mode=catalog.get(p.systemID).locked?'disabled':'off';x.requestedPower=0;x.deliveredPower=0;if(p.systemID==='shields')s.shields.raised=false;}}
    const event=emit(s,'ship.damage.received',{impactID:p.impactID,amount:p.amount,shieldAbsorbed:absorbed,hullDamage,systemID:p.systemID});
    const result={ok:true,actionID:event.actionID,shieldAbsorbed:absorbed,hullDamage,hull:s.hull};s.processedImpacts[key]={signature,result:clone(result)};return result;
  },
  'ship.reportDamageIncident':(s,p)=>{
    if(typeof p.incidentID!=='string'||!p.incidentID||!['hull-breach','fire'].includes(p.type)||!Number.isInteger(p.deck)||p.deck<1||p.deck>5)return fail('incident','Provide an incident ID, fire or hull-breach type, and deck 1–5.');
    const key='incident:'+p.incidentID;if(own(s.incidents,key)){
      const old=s.incidents[key];if(old.type!==p.type||old.deck!==p.deck||old.location!==p.location)return fail('incident-reused','Incident ID was reused for different content.');return {ok:true,incident:clone(old)};
    }
    s.incidents[key]={id:p.incidentID,type:p.type,deck:p.deck,location:p.location,contained:false,suppressed:false,repaired:false};
    emit(s,'damage.incident.reported',s.incidents[key]);automaticDamageControl(s);return {ok:true,incident:clone(s.incidents[key])};
  },
  'ship.startRepair':(s,p)=>{
    if(!catalog.has(p.systemID))return fail('system','Unknown system.');if(catalog.get(p.systemID).locked)return fail('captain-disabled',catalog.get(p.systemID).lockReason);
    const crew=typeof p.assignmentID==='string'?assignment(p.assignmentID,p.systemID):null;
    if(!crew)return fail('crew-assignment','A matching active repair assignment with skill level 0–5 must come from the crew roster.');
    if(s.installed[p.systemID].condition>=100)return fail('repair-not-needed','The system is undamaged.');
    if(Object.values(s.repairJobs).some(j=>j.systemID===p.systemID&&j.status!=='completed'))return fail('repair-active','A repair job already exists for this system.');
    const material=getRepairMaterialCost(crew.skillLevel,s.balance.repairPartsPerJob);
    if(material.subunits>0){const used=consumeCargo(s,'repairMaterial',material.subunits,'repair order: '+p.systemID);if(!used.ok)return used;}
    const event=emit(s,'repair.started',{systemID:p.systemID,assignmentID:p.assignmentID,skillLevel:crew.skillLevel,
      partsCommitted:material.materialUnits,materialSubunits:material.subunits});
    s.repairJobs[event.actionID]={id:event.actionID,systemID:p.systemID,assignmentID:p.assignmentID,status:'active',progressSeconds:0,
      materialSubunits:material.subunits,skillLevel:crew.skillLevel};return {ok:true,jobID:event.actionID};
  },
  'ship.resupplyCargo':(s,p)=>{
    const planned=planCargoReplenish(s._cargo,{itemID:p.itemID,amount:p.amount,reason:p.reason});
    if(!planned.ok)return planned;
    if(p.itemID==='food')s._cargo.items.food.amount=Math.min(100,s._cargo.items.food.amount+planned.added);
    else s._cargo.items[p.itemID].amount+=planned.added;
    s._cargoEvents.push(planned.event);
    const ev=emit(s,'cargo.resupplied',{itemID:p.itemID,amount:planned.added,reason:p.reason});
    return {ok:true,actionID:ev.actionID,added:planned.added};
  },
  'ship.resupplyFuel':(s,p)=>{
    const amAdd=nonnegative(p.antimatter)?p.antimatter:0;
    const dAdd=nonnegative(p.deuterium)?p.deuterium:0;
    if(amAdd<=0&&dAdd<=0)return fail('fuel-request','Provide a positive antimatter or deuterium quantity.');
    const b=s.balance;
    const amCap=b.totalFuelCapacity*.25,dCap=b.totalFuelCapacity*.75;
    const amRoom=Math.max(0,amCap-s.resources.antimatter),dRoom=Math.max(0,dCap-s.resources.deuterium);
    const actualAm=Math.min(amAdd,amRoom),actualD=Math.min(dAdd,dRoom);
    if(actualAm<=EPS&&actualD<=EPS)return fail('fuel-full','Engineering reactor fuel tanks are already at capacity.');
    s.resources.antimatter=Math.min(amCap,s.resources.antimatter+actualAm);
    s.resources.deuterium=Math.min(dCap,s.resources.deuterium+actualD);
    const ev=emit(s,'fuel.resupplied',{antimatter:actualAm,deuterium:actualD,reason:p.reason});
    return {ok:true,actionID:ev.actionID,antimatter:actualAm,deuterium:actualD};
  }
};
function automaticDamageControl(s){
  for(const incident of Object.values(s.incidents)){
    if(incident.type==='hull-breach'&&!incident.repaired){const contained=powered(s,'breach-forcefields');
      if(contained!==incident.contained){incident.contained=contained;emit(s,contained?'hull-breach.contained':'hull-breach.containment-lost',{incidentID:incident.id,deck:incident.deck});}}
    if(incident.type==='fire'&&!incident.suppressed&&powered(s,'fire-suppression')){incident.suppressed=true;emit(s,'fire.automatically-suppressed',{incidentID:incident.id,deck:incident.deck});}
  }
}
function generate(s,dt,demand){
  let generated=0;const b=s.balance,fuelLimit=(stock,rate)=>rate>0?stock/rate:Infinity;
  const eps=operable(s,'eps')&&s.installed.eps.mode==='active';
  for(const [name,id,rate,amRate,dRate] of [
    ['main','warp-core',b.mainGenerationPerSecond,b.mainAntimatterPerEnergy,b.mainDeuteriumPerEnergy],
    ['auxiliary','aux-fusion',b.auxGenerationPerSecond,0,b.auxDeuteriumPerEnergy]
  ]){
    const x=s.installed[id];let status='running';
    if(x.mode!=='active')status=x.mode;
    else if(x.condition<=0)status='damaged';
    else if(!eps)status='eps-unavailable';
    else if(demand<=EPS)status='idle-no-demand';
    else if((amRate>0&&s.resources.antimatter<=EPS)||(dRate>0&&s.resources.deuterium<=EPS))status='fuel-starved';
    const produced=status==='running'?Math.max(0,Math.min(rate*x.condition/100*dt,demand,
      fuelLimit(s.resources.antimatter,amRate),fuelLimit(s.resources.deuterium,dRate))):0;
    s.resources.antimatter=Math.max(0,s.resources.antimatter-produced*amRate);
    s.resources.deuterium=Math.max(0,s.resources.deuterium-produced*dRate);
    generated+=produced;demand=Math.max(0,demand-produced);
    if(status!==s.generationStatus[name]){s.generationStatus[name]=status;emit(s,'generation.status.changed',{generatorID:id,status});}
  }
  return generated;
}
function advanceSystems(s,dt){
  s.time+=dt;const b=s.balance;
  for(const x of Object.values(s.installed))x.cooldownRemaining=Math.max(0,x.cooldownRemaining-dt);
  const eps=operable(s,'eps')&&s.installed.eps.mode==='active';
  let limit=eps?b.epsThroughputPerSecond*s.installed.eps.condition/100*dt:0;
  const operating=DEFINITIONS.reduce((sum,d)=>{const x=s.installed[d.id];return sum+(!d.locked&&x.mode==='active'&&x.condition>0?Math.max(d.nominalPower,x.requestedPower)*dt:0);},0);
  const extra=(s.installed.shields.mode==='active'&&s.shields.charge<s.shields.capacity?b.shieldRechargePerSecond*b.shieldRechargeEnergyPerPoint*dt:0)
    +Object.values(s.repairJobs).filter(j=>j.status!=='completed').length*b.repairEnergyPerSecond*dt;
  const room=Math.max(0,b.energyCapacity-s.energy.reserve)+Math.max(0,b.emergencyCapacity-s.energy.emergency);
  const generated=generate(s,dt,room+Math.min(limit,operating+extra));
  let pool=generated,reserveBudget=b.maxReserveDischargePerSecond*dt,emergencyBudget=b.maxEmergencyDischargePerSecond*dt;
  let delivered=0,discharged=0,unmet=0;
  for(const x of Object.values(s.installed))x.deliveredPower=0;
  for(const d of DEFINITIONS.slice().sort((a,b)=>a.priority-b.priority)){
    const x=s.installed[d.id];if(d.locked){x.mode='disabled';x.requestedPower=0;continue;}
    if(x.mode!=='active'||x.condition<=0)continue;
    const required=Math.max(d.nominalPower,x.requestedPower)*dt;
    const supply=Math.max(0,Math.min(required,limit,pool+Math.min(s.energy.reserve,reserveBudget)+Math.min(s.energy.emergency,emergencyBudget)));
    const direct=Math.min(pool,supply);pool-=direct;let rest=supply-direct;
    const reserve=Math.min(rest,s.energy.reserve,reserveBudget);s.energy.reserve-=reserve;reserveBudget-=reserve;rest-=reserve;
    const emergency=Math.min(rest,s.energy.emergency,emergencyBudget);s.energy.emergency-=emergency;emergencyBudget-=emergency;
    discharged+=reserve+emergency;limit=Math.max(0,limit-supply);delivered+=supply;unmet+=Math.max(0,required-supply);x.deliveredPower=supply/dt;
  }
  let charge=Math.min(pool,Math.max(0,b.energyCapacity-s.energy.reserve));s.energy.reserve+=charge;pool-=charge;
  charge=Math.min(pool,Math.max(0,b.emergencyCapacity-s.energy.emergency));s.energy.emergency+=charge;
  const extraSpend=cost=>{
    if(cost>limit+EPS||cost>reserveBudget+EPS||cost>s.energy.reserve+EPS)return false;
    s.energy.reserve=Math.max(0,s.energy.reserve-cost);reserveBudget=Math.max(0,reserveBudget-cost);limit=Math.max(0,limit-cost);discharged+=cost;return true;
  };
  if(s.shields.raised&&!powered(s,'shields')){s.shields.raised=false;emit(s,'shields.power-lost');}
  if(powered(s,'shields')&&s.shields.charge<s.shields.capacity){
    const cost=b.shieldRechargeEnergyPerPoint;
    const points=Math.max(0,Math.min(b.shieldRechargePerSecond*dt,s.shields.capacity-s.shields.charge,cost>0?Math.min(s.energy.reserve,reserveBudget,limit)/cost:Infinity));
    if(extraSpend(points*cost))s.shields.charge+=points;
  }
  automaticDamageControl(s);
  for(const job of Object.values(s.repairJobs)){
    if(job.status==='completed')continue;
    const ready=Boolean(assignment(job.assignmentID,job.systemID))&&powered(s,'eps')&&extraSpend(b.repairEnergyPerSecond*dt);
    const status=ready?'active':'paused';if(job.status!==status){job.status=status;emit(s,'repair.'+status,{jobID:job.id,systemID:job.systemID});}
    if(!ready)continue;
    const x=s.installed[job.systemID];x.condition=Math.min(100,x.condition+dt/b.repairSecondsPerConditionPoint);job.progressSeconds+=dt;
    if(x.condition>=100){job.status='completed';emit(s,'repair.completed',{jobID:job.id,systemID:job.systemID,assignmentID:job.assignmentID});}
  }
  for(const wearId of ['warp-core','aux-fusion','emergency-warp-drive','impulse']){
    const wx=s.installed[wearId];
    if(wx&&wx.mode==='active'&&wx.condition>5){
      wx.condition=Math.max(5,wx.condition-0.002*dt);
    }
  }
  s.power={generated:generated/dt,delivered:delivered/dt,discharged:discharged/dt,unmet:unmet/dt};
}
