/**
 * U.S.S. CAUSALITY — 50-crew manifest, bridge seats, Sickbay (3 beds),
 * and Engineering repair team assignment resolver for ship.js.
 */

const CREW_STORAGE_KEY = 'andromeda.crew.v1';
const BRIDGE_OFFICERS_KEY = 'andromeda.bridgeOfficers.v1';
const MAX_SICKBAY_BEDS = 3;

export const BRIDGE_CANDIDATES = Object.freeze([
  { id: 'tvala', name: "Cmdr. T'Vala", rank: 'Cmdr.', dept: 'Science', specialty: 'Science / Astrometrics', repairSkill: 3 },
  { id: 'vance', name: 'Lt. Cmdr. Marcus Vance', rank: 'Lt. Cmdr.', dept: 'Engineering', specialty: 'Engineering / Propulsion', repairSkill: 5 },
  { id: 'vor', name: 'Lt. Cmdr. Kaelen Vor', rank: 'Lt. Cmdr.', dept: 'Tactical', specialty: 'Tactical / Security', repairSkill: 2 },
  { id: 'quinn', name: 'Lt. Seraiah Quinn', rank: 'Lt.', dept: 'Engineering', specialty: 'Warp Field Diagnostics', repairSkill: 4 },
  { id: 'sar', name: 'Lt. Tovin Sar', rank: 'Lt.', dept: 'Science', specialty: 'Sensor Telemetry', repairSkill: 3 },
  { id: 'park', name: 'Ens. Rhea Park', rank: 'Ens.', dept: 'Tactical', specialty: 'Deflector & Weapons', repairSkill: 3 },
  { id: 'moreno', name: 'Ens. Dax Moreno', rank: 'Ens.', dept: 'Operations', specialty: 'Operations / Damage Control', repairSkill: 4 }
]);

export const DEFAULT_BRIDGE_SEATS = Object.freeze({
  engineering: 'vance',
  tactical: 'vor',
  science: 'tvala'
});

const EXTRA_CREW_SEED = [
  ['Chief Miles Callahan', 'CPO', 'Engineering', 'EPS & Impulse Maintenance', 5],
  ['Lt. Nia Solis', 'Lt.', 'Medical', 'Chief Medical Officer', 1],
  ['Ens. Tariq Haddad', 'Ens.', 'Engineering', 'Plasma Conduit Specialist', 4],
  ['PO1 Helena Novak', 'PO1', 'Engineering', 'Hull Structural Integrity', 4],
  ['PO2 Mateo Cruz', 'PO2', 'Engineering', 'Antimatter Containment', 3],
  ['Crewman Soren Lindqvist', 'Crewman', 'Engineering', 'Deuterium Cryogenics', 3],
  ['Crewman Priya Nair', 'Crewman', 'Engineering', 'Replicator & Transporter Tech', 3],
  ['PO1 Kenji Takahashi', 'PO1', 'Engineering', 'Nacelle Field Calibration', 4],
  ['Crewman Bria Osei', 'Crewman', 'Engineering', 'Damage Control & Forcefields', 3],
  ['Crewman Rowan Patel', 'Crewman', 'Engineering', 'Subspace Coil Assembly', 2],
  ['PO2 Astrid Holm', 'PO2', 'Engineering', 'Auxiliary Fusion Tech', 3],
  ['Crewman Devon Brooks', 'Crewman', 'Engineering', 'Shuttlebay Maintenance', 2],
  ['Lt. jg. Mira Alverez', 'Lt. jg.', 'Science', 'Stellar Cartography', 2],
  ['Ens. Korrath Vex', 'Ens.', 'Science', 'Exobiology & Survey', 1],
  ['PO1 Tessa Cho', 'PO1', 'Science', 'Planetary Geology', 2],
  ['PO2 Owen Gallagher', 'PO2', 'Science', 'Meteorological Sensors', 2],
  ['Crewman Nala Ibrahim', 'Crewman', 'Science', 'Subspace Signal Analysis', 2],
  ['Crewman Jonas Becker', 'Crewman', 'Science', 'Astrometrics Analyst', 1],
  ['Crewman Lyra Chen', 'Crewman', 'Science', 'Quantum Telemetry', 2],
  ['Lt. jg. Garrick Thorne', 'Lt. jg.', 'Tactical', 'Phaser Array Calibration', 3],
  ['Ens. Zuri Mensah', 'Ens.', 'Tactical', 'Photon Torpedo Ordnance', 3],
  ['PO1 Viktor Kozlov', 'PO1', 'Tactical', 'Deflector Shield Modulation', 3],
  ['PO2 Camille Laurent', 'PO2', 'Tactical', 'Shipboard Security', 1],
  ['Crewman Idris Kalu', 'Crewman', 'Tactical', 'Armory Technician', 2],
  ['Crewman Hannah Walsh', 'Crewman', 'Tactical', 'Tactical Sensor Mate', 1],
  ['Crewman Leo Sato', 'Crewman', 'Tactical', 'Fire Control Support', 2],
  ['Lt. jg. Amara Reyes', 'Lt. jg.', 'Operations', 'CONN / Subspace Comms', 2],
  ['Ens. Nolan Harper', 'Ens.', 'Operations', 'Quartermaster & Cargo', 2],
  ['PO1 Farah Mansour', 'PO1', 'Operations', 'Transporter Chief', 3],
  ['PO2 Evan Kowalski', 'PO2', 'Operations', 'Life Support Monitor', 3],
  ['Crewman Maya Bennett', 'Crewman', 'Operations', 'Cargo Logistics', 2],
  ['Crewman Caleb Frost', 'Crewman', 'Operations', 'Environmental Systems', 2],
  ['Crewman Chloe Dubois', 'Crewman', 'Operations', 'Communications Mate', 1],
  ['Crewman Dante Silva', 'Crewman', 'Operations', 'Shuttle Ops Crew', 2],
  ['Lt. jg. Iris Vance-Kerr', 'Lt. jg.', 'Medical', 'Xenomedicine', 1],
  ['PO1 Malik Okafor', 'PO1', 'Medical', 'Field Medic / Away Team', 1],
  ['PO2 Elena Morozova', 'PO2', 'Medical', 'Sickbay Nurse', 0],
  ['Crewman Samira Youssef', 'Crewman', 'Medical', 'Bio-Filter Technician', 1],
  ['Ens. Declan Murphy', 'Ens.', 'Command', 'Helm & Flight Operations', 2],
  ['PO2 Kira Lindholm', 'PO2', 'Command', 'Captain’s Yeoman', 1],
  ['Crewman Theo Mercer', 'Crewman', 'Operations', 'Hydroponics & Rations', 1],
  ['Crewman Yuna Park', 'Crewman', 'Science', 'Mineral Spectroscopy', 2],
  ['Crewman Zane Morales', 'Crewman', 'Engineering', 'EPS Relay Mate', 3]
];

function buildBaseRoster() {
  const officers = BRIDGE_CANDIDATES.map(o => ({
    id: o.id,
    name: o.name,
    rank: o.rank,
    dept: o.dept,
    specialty: o.specialty,
    repairSkill: o.repairSkill,
    isBridgeCandidate: true
  }));

  const others = EXTRA_CREW_SEED.map(([name, rank, dept, specialty, repairSkill], idx) => ({
    id: `crew-${String(idx + 8).padStart(2, '0')}`,
    name,
    rank,
    dept,
    specialty,
    repairSkill,
    isBridgeCandidate: false
  }));

  return [...officers, ...others];
}

const BASE_ROSTER = Object.freeze(buildBaseRoster());
const VALID_CREW_IDS = new Set(BASE_ROSTER.map(c => c.id));
const VALID_BRIDGE_IDS = new Set(BRIDGE_CANDIDATES.map(c => c.id));

let bridgeSeats = loadBridgeSeats();
let crewStates = loadCrewStates();

function loadBridgeSeats() {
  try {
    const raw = localStorage.getItem(BRIDGE_OFFICERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        engineering: parsed.engineering === '' || VALID_BRIDGE_IDS.has(parsed.engineering)
          ? parsed.engineering
          : DEFAULT_BRIDGE_SEATS.engineering,
        tactical: parsed.tactical === '' || VALID_BRIDGE_IDS.has(parsed.tactical)
          ? parsed.tactical
          : DEFAULT_BRIDGE_SEATS.tactical,
        science: parsed.science === '' || VALID_BRIDGE_IDS.has(parsed.science)
          ? parsed.science
          : DEFAULT_BRIDGE_SEATS.science
      };
    }
  } catch {
    // Ignore storage issues.
  }
  return { ...DEFAULT_BRIDGE_SEATS };
}

function saveBridgeSeats() {
  try {
    localStorage.setItem(BRIDGE_OFFICERS_KEY, JSON.stringify(bridgeSeats));
  } catch {
    // Ignore storage issues.
  }
}

function loadCrewStates() {
  const out = {};
  for (const c of BASE_ROSTER) {
    out[c.id] = { sickbay: false, assignment: null };
  }
  try {
    const raw = localStorage.getItem(CREW_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const id of VALID_CREW_IDS) {
          const entry = parsed[id];
          if (!entry || typeof entry !== 'object') continue;
          out[id] = {
            sickbay: Boolean(entry.sickbay),
            assignment: entry.assignment && typeof entry.assignment.assignmentID === 'string'
              ? {
                  assignmentID: entry.assignment.assignmentID,
                  jobType: 'repair',
                  systemID: String(entry.assignment.systemID || ''),
                  active: Boolean(entry.assignment.active)
                }
              : null
          };
        }
      }
    }
  } catch {
    // Ignore storage issues.
  }
  return out;
}

function saveCrewStates() {
  try {
    localStorage.setItem(CREW_STORAGE_KEY, JSON.stringify(crewStates));
  } catch {
    // Ignore storage issues.
  }
  window.dispatchEvent(new CustomEvent('andromeda:crew-changed'));
}

export function getBridgeSeats() {
  return { ...bridgeSeats };
}

export function setBridgeSeat(seat, officerId) {
  if (!['engineering', 'tactical', 'science'].includes(seat)) return getBridgeSeats();
  const nextId = VALID_BRIDGE_IDS.has(officerId) ? officerId : '';
  if (nextId) {
    for (const other of ['engineering', 'tactical', 'science']) {
      if (other !== seat && bridgeSeats[other] === nextId) {
        bridgeSeats[other] = '';
      }
    }
  }
  bridgeSeats[seat] = nextId;
  saveBridgeSeats();
  window.dispatchEvent(
    new CustomEvent('andromeda:bridge-officers-changed', { detail: { ...bridgeSeats } })
  );
  return getBridgeSeats();
}

export function getBridgeSeatFor(crewId) {
  for (const seat of ['engineering', 'tactical', 'science']) {
    if (bridgeSeats[seat] === crewId) return seat;
  }
  return null;
}

export function getCrewRoster() {
  return BASE_ROSTER.map(base => {
    const st = crewStates[base.id] || { sickbay: false, assignment: null };
    return {
      ...base,
      bridgeSeat: getBridgeSeatFor(base.id),
      sickbay: Boolean(st.sickbay),
      assignment: st.assignment ? { ...st.assignment } : null
    };
  });
}

export function getCrewMember(crewId) {
  const base = BASE_ROSTER.find(c => c.id === crewId);
  if (!base) return null;
  const st = crewStates[base.id] || { sickbay: false, assignment: null };
  return {
    ...base,
    bridgeSeat: getBridgeSeatFor(base.id),
    sickbay: Boolean(st.sickbay),
    assignment: st.assignment ? { ...st.assignment } : null
  };
}

export function getSickbayCount() {
  return BASE_ROSTER.filter(c => crewStates[c.id]?.sickbay).length;
}

export function toggleCrewSickbay(crewId) {
  if (!VALID_CREW_IDS.has(crewId)) return { ok: false, message: 'Unknown crew member.' };
  const st = crewStates[crewId];
  if (!st.sickbay && getSickbayCount() >= MAX_SICKBAY_BEDS) {
    return { ok: false, message: `Sickbay is at maximum capacity (${MAX_SICKBAY_BEDS} beds).` };
  }
  st.sickbay = !st.sickbay;
  if (st.sickbay) st.assignment = null;
  saveCrewStates();
  return { ok: true, sickbay: st.sickbay };
}

export function clearCrewAssignment(crewId) {
  if (!VALID_CREW_IDS.has(crewId)) return false;
  if (!crewStates[crewId].assignment) return false;
  crewStates[crewId].assignment = null;
  saveCrewStates();
  return true;
}

export function assignCrewToRepair(crewId, systemID) {
  const base = BASE_ROSTER.find(c => c.id === crewId);
  if (!base) return { ok: false, message: 'Unknown crew member.' };
  const st = crewStates[crewId];
  if (st.sickbay) return { ok: false, message: `${base.name} is currently in Sickbay.` };
  if (st.assignment?.active && st.assignment.systemID !== systemID) {
    return { ok: false, message: `${base.name} is already repairing ${st.assignment.systemID}.` };
  }

  const assignmentID = `assign:${crewId}:${systemID}`;
  st.assignment = {
    assignmentID,
    jobType: 'repair',
    systemID,
    active: true
  };
  saveCrewStates();
  return {
    ok: true,
    crewMember: getCrewMember(crewId),
    assignmentID,
    skillLevel: base.repairSkill
  };
}

export function assignBestRepairCrew(systemID) {
  // Prefer idle crew already assigned to this system, then assigned Engineering bridge officer,
  // then highest repairSkill idle crew in Engineering/Operations/any dept.
  const roster = getCrewRoster().filter(c => !c.sickbay);
  const already = roster.find(
    c => c.assignment?.active && c.assignment.systemID === systemID
  );
  if (already) {
    return {
      ok: true,
      crewMember: already,
      assignmentID: already.assignment.assignmentID,
      skillLevel: already.repairSkill
    };
  }

  const idle = roster.filter(c => !c.assignment?.active);
  if (!idle.length) {
    return { ok: false, message: 'All healthy crew members are currently busy on other repair teams.' };
  }

  idle.sort((a, b) => {
    const aBridge = a.bridgeSeat === 'engineering' ? 2 : a.bridgeSeat ? 1 : 0;
    const bBridge = b.bridgeSeat === 'engineering' ? 2 : b.bridgeSeat ? 1 : 0;
    if (b.repairSkill !== a.repairSkill) return b.repairSkill - a.repairSkill;
    if (bBridge !== aBridge) return bBridge - aBridge;
    const aEng = a.dept === 'Engineering' ? 1 : 0;
    const bEng = b.dept === 'Engineering' ? 1 : 0;
    return bEng - aEng;
  });

  return assignCrewToRepair(idle[0].id, systemID);
}

/**
 * Synchronous resolver passed to ship.js connectCrewRepairRoster(resolver).
 * Must return { active: true, jobType: 'repair', systemID, skillLevel } or null.
 */
export function resolveRepairAssignment(assignmentID) {
  if (typeof assignmentID !== 'string' || !assignmentID) return null;
  for (const base of BASE_ROSTER) {
    const st = crewStates[base.id];
    if (st?.assignment?.assignmentID === assignmentID && st.assignment.active && !st.sickbay) {
      return {
        active: true,
        jobType: 'repair',
        systemID: st.assignment.systemID,
        skillLevel: base.repairSkill,
        crewID: base.id,
        crewName: base.name
      };
    }
  }
  return null;
}

export function findAssigneeForJob(assignmentID) {
  const resolved = resolveRepairAssignment(assignmentID);
  if (resolved) return resolved;
  // Fallback parse from assign:<crewId>:<systemId>
  if (typeof assignmentID === 'string' && assignmentID.startsWith('assign:')) {
    const parts = assignmentID.split(':');
    const base = BASE_ROSTER.find(c => c.id === parts[1]);
    if (base) {
      return {
        crewID: base.id,
        crewName: base.name,
        skillLevel: base.repairSkill,
        systemID: parts[2] || ''
      };
    }
  }
  return null;
}

/**
 * Releases crew members whose repairJobs have completed or no longer exist in shipSystems.
 */
export function syncCompletedRepairs(shipSystemsSnap) {
  const jobs = Object.values(shipSystemsSnap?.repairJobs || {});
  const activeAssignmentIds = new Set(
    jobs.filter(j => j.status !== 'completed').map(j => j.assignmentID)
  );
  let changed = false;
  for (const base of BASE_ROSTER) {
    const st = crewStates[base.id];
    if (st?.assignment && !activeAssignmentIds.has(st.assignment.assignmentID)) {
      st.assignment = null;
      changed = true;
    }
  }
  if (changed) saveCrewStates();
}

export function getCrewSummary() {
  const roster = getCrewRoster();
  const sickbay = roster.filter(c => c.sickbay).length;
  const repairing = roster.filter(c => c.assignment?.active).length;
  return {
    total: roster.length,
    healthy: roster.length - sickbay,
    sickbay,
    maxSickbay: MAX_SICKBAY_BEDS,
    repairing,
    idle: roster.length - sickbay - repairing
  };
}
