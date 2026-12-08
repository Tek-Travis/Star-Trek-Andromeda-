import { ship } from './state.js';

/**
 * Cargo inventory domain — staged integration, NOT active on import.
 *
 * Owns food, Class 7 photon torpedoes, and repair-material quantities.
 * Engineering owns antimatter, deuterium, and energy. Dilithium is absent.
 *
 * Startup integration (in the forthcoming ship.js replacement):
 *   const initialState = {
 *     shipSystems: existingShipInitialState,
 *     cargo: createInitialCargoState()
 *   };
 *   // After the central store exists:
 *   registerCargo(store);
 *
 * The commented initialState example above is descriptive, not executable.
 * main.js will still call updateShipSystems(dt) ONCE. That coordinator advances
 * the central store ONCE, which advances both registered domains. Never add a
 * second Cargo timer or a second store.step() for food.
 *
 * Do NOT register this while the old ship.js still owns ammunition/parts or
 * simulation.js still consumes food. Those owners must be migrated together.
 * No existing stock or getter is changed by merely importing this module.
 *
 * Food preserves the legacy 0–100 percentage-point scale and consumption:
 *   (0.0001 + crew * 0.0001) * efficiency * dt
 * No kilograms, meals, cargo-mass limit, replenishment, or crew survival effects
 * are invented. A food-depleted event is a notification, not a flight policy.
 * Navigation/main decide travel availability in their coordinated replacements.
 *
 * Weapons/repairs propose a Cargo consumption event in the SAME transaction as
 * their ship-system changes. planCargoConsumption() never spends by itself.
 * Do not dispatch a separate inventory charge after accepting a shot or repair.
 * The central command ID supplies transaction deduplication.
 */
const FORMAT='causality-cargo',VERSION=1;
const ITEM_IDS=['food','class7Torpedoes','repairMaterial'];
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const nonnegative=value=>finite(value)&&value>=0;
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
  &&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const clone=value=>JSON.parse(JSON.stringify(value));
const deny=(code,message)=>({ok:false,code,message});
export const CARGO_CONTRACT_VERSION=1;
export const CARGO_EVENTS=Object.freeze({
  CONSUMED:'cargo.inventory.consumed',
  REPLENISHED:'cargo.inventory.replenished',
  FOOD_ADVANCED:'cargo.food.consumption-advanced',
  FOOD_DEPLETED:'cargo.food.depleted'
});

/** Call only when preparing the coordinated store's initial state. */
export function createInitialCargoState(options={}){
  if(!plain(options))throw new Error('Cargo initialization options must be a plain object.');
  for(const key of Object.keys(options))if(!['foodPercent','class7Torpedoes','repairMaterialUnits'].includes(key))throw new Error('Unknown Cargo option: '+key);
  const foodPercent=options.foodPercent??ship.food;
  const torpedoes=options.class7Torpedoes??50;
  const materialUnits=options.repairMaterialUnits??100;
  if(!finite(foodPercent)||foodPercent<0||foodPercent>100)throw new Error('Initial food must be between 0 and 100 percentage points.');
  if(!Number.isSafeInteger(torpedoes)||torpedoes<0)throw new Error('Torpedoes must be a nonnegative safe integer.');
  if(!nonnegative(materialUnits)||!Number.isSafeInteger(Math.round(materialUnits*1000))||Math.abs(materialUnits*1000-Math.round(materialUnits*1000))>1e-7)throw new Error('Repair material must be a nonnegative quantity in thousandths of a unit.');
  return {
    format:FORMAT,version:VERSION,
    items:{
      food:{amount:foodPercent,capacity:100,unit:'percentage-points'},
      class7Torpedoes:{amount:torpedoes,capacity:null,unit:'torpedoes'},
      repairMaterial:{amount:Math.round(materialUnits*1000),capacity:null,
        unit:'material-subunits',subunitsPerUnit:1000}
    }
  };
}
export function validateCargoState(s){
  if(!plain(s)||s.format!==FORMAT||s.version!==VERSION||!plain(s.items))return 'Unsupported Cargo state.';
  const keys=Object.keys(s.items);
  if(keys.length!==ITEM_IDS.length||ITEM_IDS.some(id=>!own(s.items,id)))return 'Cargo inventory item catalog mismatch.';
  const f=s.items.food,t=s.items.class7Torpedoes,r=s.items.repairMaterial;
  if(!plain(f)||!nonnegative(f.amount)||f.amount>100||f.capacity!==100||f.unit!=='percentage-points')return 'Invalid food quantity or scale.';
  if(!plain(t)||!Number.isSafeInteger(t.amount)||t.amount<0||t.capacity!==null||t.unit!=='torpedoes')return 'Invalid torpedo inventory.';
  if(!plain(r)||!Number.isSafeInteger(r.amount)||r.amount<0||r.capacity!==null||r.unit!=='material-subunits'||r.subunitsPerUnit!==1000)return 'Invalid repair-material inventory.';
  return true;
}
function requireCargo(snapshot){
  const s=snapshot?.cargo,validation=validateCargoState(s);
  if(validation!==true)throw new Error(String(validation));return s;
}
function validateDemand(demand){
  if(!plain(demand)||!Number.isSafeInteger(demand.crew)||demand.crew<0||!nonnegative(demand.efficiency))throw new Error('Food demand requires a nonnegative integer crew count and finite nonnegative efficiency.');
}
function validStep(p){
  if(!plain(p)||!finite(p.dt)||p.dt<=0||p.dt>.25)return 'Cargo updates require steps of more than zero and at most 0.25 seconds.';
  try{validateDemand(p);}catch(error){return error.message;}return true;
}
function foodUse(amount,dt,crew,efficiency){
  const requested=(.0001+crew*.0001)*efficiency*dt;
  if(!finite(requested))throw new Error('Food demand overflowed.');
  return Math.min(amount,requested);
}
function validConsumption(p){
  if(!plain(p)||!ITEM_IDS.includes(p.itemID)||!finite(p.amount)||p.amount<=0)return 'An inventory consumption event requires a known item and positive quantity.';
  if(p.itemID!=='food'&&!Number.isSafeInteger(p.amount))return 'Torpedoes and repair-material subunits must be whole safe integers.';
  if(typeof p.reason!=='string'||!p.reason.trim())return 'Inventory consumption requires a reason.';
  return true;
}

/**
 * Pure proposal helper. Amount is in the item's stored units: percentage points
 * for food, whole torpedoes, or whole repair-material SUBUNITS. For example,
 * a 0.250-unit repair costs 250 subunits. This helper does not set skill rules.
 */
export function planCargoConsumption(cargo,{itemID,amount,reason}={}){
  const validation=validateCargoState(cargo);if(validation!==true)return deny('cargo-state',String(validation));
  const p={itemID,amount,reason},valid=validConsumption(p);
  if(valid!==true)return deny('cargo-request',String(valid));
  if(cargo.items[itemID].amount<amount)return deny('cargo-insufficient','Insufficient '+itemID+' stock.');
  return {ok:true,event:{type:CARGO_EVENTS.CONSUMED,payload:p},
    remaining:cargo.items[itemID].amount-amount};
}
export function planCargoReplenish(cargo,{itemID,amount,reason}={}){
  const validation=validateCargoState(cargo);if(validation!==true)return deny('cargo-state',String(validation));
  const p={itemID,amount,reason},valid=validConsumption(p);
  if(valid!==true)return deny('cargo-request',String(valid));
  let added=amount;
  if(itemID==='food'){
    const room=Math.max(0,100-cargo.items.food.amount);
    if(room<=1e-9)return deny('cargo-full','Food reserve is already at 100%.');
    added=Math.min(amount,room);
  }
  return {ok:true,added,event:{type:CARGO_EVENTS.REPLENISHED,payload:{itemID,amount:added,reason}},
    nextAmount:cargo.items[itemID].amount+added};
}

/** Read-only demand lookup. It must not assign crew or mutate game state. */
export function registerCargo(store,{getFoodDemand=()=>({crew:ship.crew,efficiency:ship.efficiency})}={}){
  if(!store||typeof store.getDomain!=='function'||typeof store.registerDomain!=='function'||typeof store.registerEvent!=='function')throw new Error('Cargo requires a compatible central store.');
  if(typeof getFoodDemand!=='function')throw new Error('getFoodDemand must be a synchronous read-only function.');
  const validation=validateCargoState(store.getDomain('cargo'));if(validation!==true)throw new Error(String(validation));
  store.registerDomain('cargo',{
    owner:'cargo.js',validate:validateCargoState,order:20,
    step:(s,dt)=>{
      if(!finite(dt)||dt<=0||dt>.25)throw new Error('Cargo step must be more than zero and at most 0.25 seconds.');
      if(s.items.food.amount<=0)return {events:[]};
      const demand=getFoodDemand();validateDemand(demand);
      const consumed=foodUse(s.items.food.amount,dt,demand.crew,demand.efficiency);
      if(consumed<=0)return {events:[]};
      const events=[{type:CARGO_EVENTS.FOOD_ADVANCED,record:false,
        payload:{dt,crew:demand.crew,efficiency:demand.efficiency}}];
      if(consumed===s.items.food.amount)events.push({type:CARGO_EVENTS.FOOD_DEPLETED,payload:{cause:'routine-consumption'}});
      return {events};
    }
  });
  store.registerEvent(CARGO_EVENTS.FOOD_ADVANCED,{
    domain:'cargo',validate:validStep,
    reduce:(s,p)=>{
      const next=clone(s),f=next.items.food;
      f.amount=Math.max(0,f.amount-foodUse(f.amount,p.dt,p.crew,p.efficiency));return next;
    }
  });
  store.registerEvent(CARGO_EVENTS.FOOD_DEPLETED,{
    domain:'cargo',
    validate:p=>plain(p)&&typeof p.cause==='string'&&p.cause.trim()?true:'A depletion cause is required.',
    reduce:s=>{if(s.items.food.amount!==0)throw new Error('Food-depleted event proposed while food remains.');return s;}
  });
  store.registerEvent(CARGO_EVENTS.CONSUMED,{
    domain:'cargo',validate:validConsumption,
    reduce:(s,p)=>{
      if(s.items[p.itemID].amount<p.amount)throw new Error('Insufficient '+p.itemID+' stock. Inventory was not changed.');
      const next=clone(s);next.items[p.itemID].amount=Math.max(0,next.items[p.itemID].amount-p.amount);return next;
    }
  });
  store.registerEvent(CARGO_EVENTS.REPLENISHED,{
    domain:'cargo',validate:validConsumption,
    reduce:(s,p)=>{
      const next=clone(s);
      if(p.itemID==='food'){
        next.items.food.amount=Math.min(100,next.items.food.amount+p.amount);
      }else{
        next.items[p.itemID].amount+=p.amount;
      }
      return next;
    }
  });
  // Validated weapon/repair/trade commands compose consumption/replenishment events themselves.
}

export function getCargoFoodPercent(snapshot){return requireCargo(snapshot).items.food.amount;}
export function getCargoInventory(snapshot){
  const s=requireCargo(snapshot);
  return {sourceDomain:'cargo',items:[
    {id:'food',label:'Food supplies',amount:s.items.food.amount,capacity:100,unit:'percentage-points'},
    {id:'class7Torpedoes',label:'Class 7 photon torpedoes',amount:s.items.class7Torpedoes.amount,capacity:null,unit:'torpedoes'},
    {id:'repairMaterial',label:'Repair material',amount:s.items.repairMaterial.amount/1000,
      subunits:s.items.repairMaterial.amount,subunitsPerUnit:1000,capacity:null,unit:'material units'}
  ]};
}
/** Optional renderer contract; a later ui.js replacement will connect it. */
export function getCargoPanel(snapshot){
  const inventory=getCargoInventory(snapshot);
  const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:3});
  return {contractVersion:CARGO_CONTRACT_VERSION,id:'cargo',label:'Cargo & resources',
    groups:[{id:'food',label:'Food supplies',items:[{
      id:'food-stock',type:'resource',label:'Food reserve',value:inventory.items[0].amount,capacity:100,unit:'percentage-points'
    }]},{id:'consumables',label:'Consumable inventory',items:inventory.items.slice(1).map(item=>({
      id:item.id,type:'system',label:item.label,status:format.format(item.amount)+' '+item.unit,actions:[]
    }))}],
    integration:{cargoCapacityIntegrated:false,collectionIntegrated:false,transfersIntegrated:false},
    notes:[
      'Cargo is the inventory owner. This display creates no stock and advances no time.',
      'Food retains the existing percentage scale and consumption formula during this migration.',
      'Torpedoes are counted individually. Repair material uses integer thousandths of a material unit.',
      'Torpedo and repair-material storage limits are not specified; no fictitious capacity meter is shown.',
      'Weapons and repairs must commit inventory use and their own state changes in the same validated transaction.',
      'Antimatter, deuterium, and energy remain Engineering resources. There is no legacy flight-fuel or dilithium inventory in Cargo.',
      'No resupply, inventory transfer, cargo mass, or new food-depletion consequence is implemented here.'
    ]};
}
export function getCargoEventDescription(event){
  const p=event?.payload??{};
  if(event?.type===CARGO_EVENTS.FOOD_DEPLETED)return 'Cargo reports that food supplies are depleted.';
  if(event?.type===CARGO_EVENTS.CONSUMED)return 'Cargo consumed '+String(p.amount)+' '+String(p.itemID)+' — '+String(p.reason)+'.';
  if(event?.type===CARGO_EVENTS.REPLENISHED)return 'Cargo received '+String(p.amount)+' '+String(p.itemID)+' — '+String(p.reason)+'.';
  return null;
}
