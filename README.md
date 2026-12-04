# Andromeda Game — Master Plan
## Design summary — November 16, 2026

This document records the current game vision, completed work, agreed requirements, and proposed features. Exact mechanics and balancing remain open unless explicitly identified as confirmed.

## 1. Core concept and story

The player captains a small ship stranded in the Andromeda Galaxy after an accident involving an experimental quantum trajectory drive.

The drive was intended to carry the ship approximately 100 light-years. An unexpected quantum-particle interaction instead sent it from the Milky Way into Andromeda.

The extreme transit damaged the ship. The crew arrives with limited supplies, no established support network, and unfamiliar surroundings.

Within the game’s story, the quantum conditions that caused the accident cannot be reconstructed. The crew cannot simply repeat the jump to return home.

The player must survive, repair the ship, obtain supplies, establish relationships, explore unfamiliar systems, and build a future in Andromeda.

### Intended experience

The ship should feel like a living, interconnected vessel—not merely a vehicle with a health bar.

The captain is responsible for:

- Keeping the ship operational.
- Managing limited fuel, food, cargo, and repair resources.
- Maintaining and upgrading interconnected systems.
- Managing and recruiting crew.
- Handling exploration, communication, diplomacy, and combat.
- Deciding which risks and journeys the ship can afford.

A proposed overall gameplay loop is:

Travel → explore a solar system → obtain supplies and contacts → manage risks → repair and upgrade → travel farther.

## 2. Current project status

The game is being built with Three.js.

### Completed foundation

The galaxy’s appearance and settings have been finalized. They should not be changed incidentally while implementing other systems.

The galaxy contains:

- A rotating top graphics layer.
- A fixed middle navigation layer.
- A rotating bottom graphics layer.
- Exactly 25 fixed destination stars that will lead to solar systems.
- Steady decorative background stars.
- Gas, nebula clouds, dust, and decorative asteroid streams in the outer layers.
- A central glow.

The galaxy map does not contain planetary or station visuals. Its purpose is travel between systems.

### Finalized galaxy configuration

The user-supplied version 5 JSON is the authoritative appearance configuration and should be retained alongside the final `galaxy.js`.

Notable final values include:

| Setting | Final value |
|---|---|
| Galaxy seed | `194726` |
| Destination stars | 25, fixed positions and IDs |
| Top rotation | Clockwise, 0.05° per second |
| Bottom rotation | Counterclockwise, 0.05° per second |
| Middle rotation | None |
| Top/bottom graphics link | Enabled |
| Background stars | 2,500 in each outer layer |
| Decorative asteroids | 1,000 in each outer layer |
| Core glow intensity | 1 |
| Core glow spread | 4 |
| Core illumination control | 20 |
| Ambient fill control | 5, with black fill color |
| Central black-hole visual | Hidden |
| Ship scale | 0.25 |
| Destination twinkle depth | 1 |
| Destination twinkle speed | 3 |
| Chart opacity | 0.1 |

The top and bottom retain deliberately different gas and nebula opacity values. Linking does not automatically overwrite those existing differences.

### Galaxy editor

The galaxy control panel remains in the source code but is hidden and disabled in the finalized build.

Its retained features include:

- Separate top, middle, bottom, and core sections.
- Numeric fields alongside normalized 1–100 sliders.
- Complete settings export and import.
- Local saving when the editor is enabled.
- A checkbox linking matching top/bottom graphics edits.

Linking must never connect the outer layers’ rotation speed, direction, or rotation enable/disable controls.

The middle layer never rotates.

The finalized hidden-editor build uses its built-in approved settings rather than allowing an older browser save to override them.

## 3. Overall UI design

The main UI must be extremely minimalist.

Two retractable panels contain the permanent game-system controls:

- Left: ship management and internal operations.
- Right: communications, command, tactical interaction, records, and game options.

### Panel placement and behavior

A small handle remains visible at each side of the screen.

The current interpretation is that the handles sit halfway up the left and right screen edges.

Clicking a handle slides its panel inward. Clicking again retracts it.

The panels:

- Extend only partway across the screen.
- Never meet in the middle.
- Leave the central gameplay view open.
- Are not full-screen management screens.

The requested “about four inches” describes the desired visual footprint. Final responsive dimensions are not yet specified.

### Left panel: ship management

Planned sections:

- Ship upgrades.
- Crew management.
- Cargo management.
- Resource management.
- Engineering.
- Maintenance and repair.
- Power generation and EPS distribution.
- Warp propulsion.
- Impulse propulsion.
- Shield-system management.
- Weapon-system management.

Detailed mechanics within these sections remain to be designed.

### Right panel: command and interaction

Planned sections:

- Communications.
- Incoming hails and messages.
- Opening hailing frequencies.
- Hailing a selected NPC ship.
- Diplomacy and requests for assistance.
- Trade and resource negotiations.
- Diplomatic-aid opportunities and related missions.
- Tactical controls.
- Captain’s log.
- Save/load.
- Game settings.

A large-scale treaty or empire-management system has not been established.

### Communications behavior

An incoming hail alerts the communications side without automatically opening a conversation.

The player:

1. Receives an alert.
2. Opens the right panel.
3. Chooses to open hailing frequencies.
4. Responds.

### Engineering versus tactical controls

Both panels may refer to shields, weapons, and power, but their responsibilities differ:

- Left panel: equipment, condition, maintenance, repair, and upgrades.
- Right panel: operating those systems during an encounter.

Both panels must use the same underlying ship state.

## 4. The player’s ship

The ship is small, practical, and resource-limited.

It begins with approximately 50 crew and accommodation for about that number.

It has:

- Limited cargo capacity.
- Limited fuel capacity.
- Limited food and resource storage.
- No holodecks.
- No luxury-ship facilities.

The player should be able to zoom in, see the ship, and fly it through the playable galaxy and solar-system views.

### Interconnected systems

Required ship systems include:

| System | Intended scope |
|---|---|
| Warp core | Antimatter-based power generation, condition, maintenance, and upgrades |
| EPS distribution | Power transfer and management, condition, capacity, and upgrades |
| Warp engines | Interstellar travel, performance, efficiency, condition, and upgrades |
| Impulse engines | Local maneuvering, performance, efficiency, condition, and upgrades |
| Shields | Protection, power demand, condition, repair, and upgrades |
| Phasers | Energy weapons, power needs, condition, and upgrades |
| Photon torpedoes | Ammunition, launcher condition, operation, and upgrades |
| Quantum torpedoes | Possible later upgrade |
| Hull and supporting systems | Damage, maintenance, and repair requirements |

The design intent is for systems to interact. For example, power generation, power distribution, and engine capability should not be treated as unrelated statistics.

Exact dependency formulas have not been selected.

### Maintenance and travel constraints

The player cannot travel across the entire galaxy in one uninterrupted trip.

Travel and continued operation are limited by:

- Fuel.
- Food and crew supplies.
- Repair resources.
- System wear and damage.
- Crew availability.
- Storage capacity.

Consumption rates, wear rates, shortage penalties, and difficulty settings remain undecided.

## 5. Upgrades and technology progression

The ship can improve throughout the game.

Upgrade categories include:

- Warp propulsion.
- Impulse propulsion.
- Shields.
- Phasers.
- Torpedo systems.
- Warp-core performance.
- EPS power transfer.
- Fuel efficiency.
- Newly discovered alien technologies.

New resources or technologies may improve warp performance without replacing the ship’s antimatter-based power model.

Whether upgrades can expand cargo, fuel, or crew capacity—and by how much—remains open.

## 6. Captain and crew

The player is the captain.

At the start of the game, the captain enters their name into the captain’s log.

### Main departments

The named bridge-officer departments are:

- Tactical.
- Science.
- Engineering.

The exact bridge roster and officer roles remain to be designed.

### Crew requirements

- Approximately 50 starting crew.
- Recruitable personnel.
- Names and records initially.
- Portrait artwork can be added later.
- Missions can result in crew losses.

Individual skills, staffing effects, assignments, injuries, replacement rules, and recruitment limits have not yet been finalized.

Whether the approximate starting count includes the captain still needs clarification.

## 7. Galaxy map versus solar-system maps

The two map scales serve different purposes.

### Galaxy map

Used for:

- Movement between systems.
- Route decisions.
- Entering solar systems.
- Future galactic travel hazards.

All missions take place inside solar systems, not on the galaxy map.

### Solar-system maps

Used for:

- Exploration.
- Planet and moon interaction.
- Resource collection.
- NPC encounters.
- Communications and diplomacy.
- Mission activities.
- Local hazards.

Examples of missions include collecting dilithium from a moon or obtaining deuterium within a system.

## 8. Procedural solar systems

Each of the 25 fixed destination stars will link to its own procedurally generated system.

Existing destination IDs, `AND-001` through `AND-025`, and their galaxy positions must remain intact.

### Required contents

Each system contains:

- One central star.
- A total of 3–9 planets.
- At least one designated habitable planet with surface liquid water and an oxygen-bearing atmosphere.
- One or two gas giants.
- When two gas giants are present, one large and one smaller giant.
- Random moons.
- At least one asteroid belt.

Gas giants and the habitable planet count toward the 3–9 total. Moons and asteroids do not.

The current proposal is one guaranteed designated Earth-like world per system. Whether additional naturally habitable worlds can occur remains open.

### Repeatable generation

The proposed generation approach derives each system’s seed from the galaxy seed and destination ID.

Returning to a destination should reproduce the same:

- Star.
- Planets.
- Moons.
- Asteroid belt.
- Initial resources.
- Initial life properties.

This deterministic approach has been proposed but is not yet implemented.

## 9. Star families

The requested gameplay families are:

1. Small dwarf stars.
2. G-type Sun-like stars.
3. Supergiants.

The appearance and system properties should vary between families.

A proposed distribution guarantees all three families appear among the 25 systems, with the remaining mix selected procedurally.

The earlier list of hypergiants, giants, subgiants, subdwarfs, and white dwarfs was reference material—not a requirement to implement every stellar class.

“Small dwarf / Sun-like / Supergiant” is the intended gameplay grouping. Detailed scientific classifications and final generation ranges remain to be specified.

## 10. Habitable-zone placement

Habitable planets should be placed using the host star’s luminosity rather than at one fixed distance for every star.

The proposed approximation is:

\[
r_{\mathrm{inner}}\approx0.95\sqrt{L_\star/L_\odot}\ \mathrm{AU}
\]

\[
r_{\mathrm{outer}}\approx1.67\sqrt{L_\star/L_\odot}\ \mathrm{AU}
\]

This is a planning approximation, not a complete planetary climate model.

The game will explicitly generate the designated world’s water and atmosphere. Being within the calculated zone alone does not satisfy those gameplay requirements.

Every star family must receive the required habitable world, including supergiants. This is an intentional gameplay rule.

## 11. Solar-system flight and animation

Planets must:

- Orbit their central star.
- Rotate on their own axes.

Moons orbit their parent planets.

Planetary orbital paths must lie on the ship’s flight plane: the X/Z plane at `Y = 0`.

Axial tilt may vary without moving planetary orbital paths out of that plane.

### Scale

Solar-system maps must feel large and allow meaningful travel.

A starting diameter of approximately 100,000 game units was proposed, but has not been approved or tested against ship speed and camera behavior.

The proposed representation separates:

- Underlying orbital distances in AU.
- Compressed playable distances.
- Visually exaggerated body sizes.

### Proposed animation model

- Time-based animation.
- Inner planets generally orbit faster than outer planets.
- Initially circular planetary orbits.
- Predictable motion rather than a full gravitational simulation.
- Spacing checks to avoid overlapping displayed bodies and orbital paths.

Exact orbital speeds, moon counts, size ranges, and compression formulas remain undecided.

## 12. Entering and leaving solar systems

### Required approach popup

When the ship approaches a galaxy destination:

- A small popup appears above that star.
- It offers “Enter solar system.”
- Gameplay continues.
- Ship control remains available.
- The popup does not pause the game or act as a blocking modal.
- Passing the star and leaving range dismisses it.
- Entry requires an explicit player action.

### Proposed interaction safeguards

- Show one popup for the nearest eligible destination.
- Use separate entry and exit thresholds to prevent flickering.
- Do not automatically take keyboard focus.
- Only the interactive button should intercept pointer input.
- Hide the popup if its star is off-screen.

### Proposed system transition

On entry:

- Remember the ship’s galaxy position and heading.
- Dismiss the popup.
- Switch to the chosen system.
- Place the ship at a safe arrival location.

On return:

- Restore the ship near its galaxy departure location.
- Suppress immediate popup reopening briefly.

The exact transition effect and return controls remain to be designed.

## 13. Planet and moon properties

Planets and moons can carry persistent environmental, biological, and resource data.

### Environmental properties

Proposed fields include:

- Body type.
- Atmosphere composition and pressure.
- Breathable status.
- Surface temperature.
- Water state.
- Terrain or biome.
- Exploration status.

### Life properties

Proposed categories include:

- Microbial life.
- Plant-like life.
- Animal-like life.
- Intelligent alien life.
- Extinct civilizations or ruins.
- Civilization development level.

These categories can coexist. “Alien life” is not simply an alternative to plants and animals.

The designated Earth-like world must have liquid surface water and an oxygen-bearing atmosphere. Complex life and intelligent inhabitants are separate generation decisions.

Exact life probabilities and civilization rules remain open.

## 14. Resources and materials

The setting is Andromeda, but the game retains the material names supplied by the user.

The following is the requested resource and material catalogue. Inclusion here does not mean every substance will be a common mineable deposit or available in the first implementation.

### Hull metals and structural materials

- Iron and other common industrial resources.
- Tritanium.
- Duranium.
- Neutronium.
- Transparent aluminum.
- Trellium-D.
- Monotanium.
- Diburnium.
- Horonium.
- Uridium.
- Cortenum / verterium cortenide.
- Bitanium.
- Nitrium.

### Crystals and gemstones

- Dilithium.
- Benamite.
- Time crystals.
- Chimerium.
- Focuser and emitter crystals.
- Linear memory crystals.
- Denevan crystals.
- Jevonite.
- Radan.
- Rigelian Flamegems.
- Spican Flame Gems.
- Kibberian Fire Diamonds.

### Fuels, energy resources, and exotic matter

- Deuterium.
- Antimatter / anti-hydrogen.
- Trilithium.
- Trilithium resin.
- Protomatter.
- Omega molecule.
- Red matter.
- Pergium.
- Paralithium.

### Industrial minerals, specialist resources, and currency

- Latinum.
- Boronite.
- Kemocite.
- Topaline.
- Zenite.
- Ryetalyn.
- Kironide.
- Gallicite.
- Bilitrium.
- Rodinium.
- Corbomite.

### Tactical and biological compounds

- Tricobalt.
- Ultritium.
- Bio-mimetic gel.
- Tholian silk.

### Proposed resource distinctions

The economy should distinguish:

- Raw deposits.
- Refined resources.
- Manufactured alloys and components.
- Biological products.
- Rare technological or story-related substances.

Corbomite was proposed as a rumor or disputed resource rather than ordinary ore. Its final role remains undecided.

Extremely exotic materials should not automatically appear in routine asteroid belts.

## 15. Resource distribution and extraction data

Resource placement should favor suitable body types instead of assigning every material with equal probability.

Proposed examples:

- Metallic asteroids: common metals and structural-resource deposits.
- Icy moons: water ice and volatile resources.
- Selected rocky moons: dilithium.
- Unusual environments: specialist minerals.
- Inhabited worlds or facilities: manufactured and biological goods.

Dilithium-bearing moons are required as a possible generated feature. Dilithium has not been guaranteed in every system.

### Proposed deposit properties

- Material ID.
- Abundance.
- Purity or quality.
- Accessibility.
- Extraction difficulty.
- Equipment requirements.
- Remaining quantity.
- Discovery status.

Mining, processing, refining, and crafting mechanics have not yet been designed.

## 16. Exploration and persistence

A proposed exploration progression is:

1. Approach identifies the body and broad type.
2. Basic scans reveal broad environmental and biological information.
3. Detailed surveys identify specific resources and better-quality information.

The exact scanning mechanics remain open.

Generated starting data should be separate from changing player-state data.

Persistent changes may include:

- Scanned or surveyed status.
- Extracted resource quantities.
- Discovered civilizations.
- Player-assigned names.
- Mission progress.
- Future ownership or colony information, if those features are approved.

Returning to a system must not reset discoveries or replenish depleted deposits unintentionally.

## 17. Missions

A small mission system is planned.

Missions may originate from:

- Alien contacts.
- NPC ships.
- Procedurally generated opportunities.

Examples include:

- Collecting dilithium from a moon.
- Obtaining deuterium in a system.
- Providing resources or diplomatic aid.

All mission activities take place within solar systems.

Mission generation, rewards, failure conditions, crew-loss probabilities, and narrative structure remain undecided.

## 18. Hazards

Two separate hazard subsystems are planned.

### Galactic hazards

Examples requested:

- Black holes.
- Quasars.
- Magnetars.
- Radiation regions or belts.

These affect travel-scale gameplay.

### Solar-system hazards

A separate system will govern local dangers encountered inside solar systems.

The exact local hazard catalogue remains open.

### Unresolved hazard decisions

- Fixed placement versus random events.
- Integration with procedural generation.
- Visibility and detection.
- Frequency.
- Damage and other consequences.
- Avoidance and countermeasures.

Earlier discussions favored future random hazards. That preference must be reconciled with later hazard-placement ideas before implementation.

No new hazards should be added to the completed galaxy as an incidental change.

## 19. Save and load

Save/load belongs in the right-side panel.

The player wants the ability to save and return to different game states.

The save format will need to preserve the ship, crew, supplies, upgrades, location, discoveries, missions, and changes to generated systems.

Manual slots, autosaving, save limits, and related rules remain undecided.

## 20. Development rules

- Discuss the overall design before further coding.
- Work on one file at a time.
- Deliver complete replacement files.
- Do not provide patches or require code hunting.
- Preserve the finalized galaxy appearance.
- Keep hidden editor code rather than deleting it.
- Separate confirmed requirements from suggestions.
- Do not silently invent major systems or balancing rules.
- Verify current integration files before changing navigation, controls, or scene transitions.

Solar-system generation, mission systems, life properties, resources, and the new side-panel UI are planned features—not completed implementations.

## 21. Important decisions still to make

Before implementation, the remaining design discussion should establish:

- The player’s long-term objectives beyond immediate survival.
- Starting ship name, class, equipment, damage, and supplies.
- Exact crew roster and staffing mechanics.
- Fuel, food, maintenance, and repair rules.
- Travel speeds, map scale, and time progression.
- Combat and targeting behavior.
- Mining, collection, processing, and trading mechanics.
- NPC civilizations and diplomatic interaction.
- Mission structure and consequences.
- Hazard behavior.
- Upgrade limits and technology progression.
- Save/load rules.
- Conditions for defeat, recovery, and continued play.

The central design principle is established: a small ship and its crew must survive and adapt together in an unfamiliar galaxy, supported by a minimalist interface and meaningful limits on supplies, personnel, and ship capability.


Understood. This adds two connected parts to the master plan: a scripted NPC system and an encounter system. No coding yet.

## NPC behavior: scripted, not generative AI

NPCs will use prewritten dialogue, behavior rules, and decision scripts—not live AI-generated responses.

Once we establish the alien species, each can have its own:

- Background and history.
- Ships.
- Attitude toward outsiders.
- Trading interests and needs.
- Negotiation behavior.
- Associated home or inhabited systems.

Their behavior can vary according to the encounter’s circumstances while remaining governed by rules we write.

## Alien civilizations

The current target is approximately **five major races and five minor races** in Andromeda.

We have not yet defined what distinguishes a major race from a minor race. Their territory, technology, influence, and histories remain for a later discussion.

Most aliens will be peaceful and willing to communicate, trade, and negotiate. Encounters should not automatically become combat.

Possible interactions already established include:

- Cargo deals.
- Material and resource exchanges.
- Requests for assistance.
- Diplomatic aid.
- Missions and opportunities arising from those relationships.

The exact species list and the balance of friendly, neutral, and hostile behavior remain undecided.

## Encounters and inhabited systems

The encounter system will provide random chances to meet alien ships.

Some solar systems will also have established associations with particular alien civilizations. That gives us two distinct things:

- Persistent inhabitants: a system belongs to, or is inhabited by, an established alien race.
- Chance encounters: the player meets an alien ship during play.

Random encounters should not regenerate a system’s civilization or change its established identity.

The locations, frequency, and conditions for chance encounters remain open. We have not yet decided whether they occur only inside systems or also during galaxy travel; missions themselves remain inside solar systems.

## Not every system contains a civilization

I’m recording your distinction as “not every system contains intelligent alien inhabitants.” Plants and animals still count as life, but they do not mean a system has a civilization.

The 25 systems can therefore include:

| System situation | What the player may find |
|---|---|
| Inhabited | An established alien civilization, ships, and opportunities for interaction |
| Uninhabited but biologically active | Vegetation, animals, water, and resources, without an intelligent civilization |
| Other uninhabited systems | Worlds and moons useful for exploration and resupply; their biological details remain to be decided |

Your earlier requirement still stands: every system has at least one designated world with liquid water and an oxygen-bearing atmosphere. That does not require every system to have intelligent inhabitants.

The resulting direction is clear: Andromeda is not a combat arena filled with enemies. It is a mixture of civilizations, encounters, and uninhabited places where your stranded crew can explore and obtain what it needs to survive.


Major races
All five travel between solar systems.

Ulvessiq — Tall, slender beings with silver-blue skin, swept-back head fins, and luminous white eyes. They are diplomatic traders.

Ozhmavri — Broad, four-armed beings with copper-colored skin and small golden eyes. They are peaceful merchants.

Pelryxuun — Feather-crested bipeds with deep violet skin, amber eyes, and delicate hands. They are diplomatic travelers.

Drazhuvek — Large, armored bipeds with charcoal skin, angular faces, and curved head spines. They are hostile conquerors.

Qethrulix — Pale, elongated beings with recessed black eyes and translucent facial plates. They are hostile xenophobes who want outsiders to leave them alone.

Minor races
These five have not traveled beyond their home solar systems.

Ishquveli — Small amphibious humanoids with teal skin, webbed hands, and colorful throat markings. They are peaceful.

Bremuqqi — Stocky, six-limbed beings with sandy-colored plates and soft facial bristles. They are peaceful.

Ossyphrel — Slender, four-eyed beings with violet skin and leaf-shaped sensory fronds. They are diplomatic.

Velqumni — Silver-furred bipeds with long ears and small secondary grasping arms. They are peaceful.

Zhurkethi — Low-slung, six-limbed reptilians with jagged copper scales and narrow yellow eyes. They are hostile.



Understood. This settles several major design questions and changes a few earlier assumptions. We are still planning; the next implementation task is the complete UI redesign—not combat, crew mechanics, or solar-system generation yet.

## 1. Presentation: short text, delivered through the crew

The game combines a flyable visual map with short, paragraph-sized reports and interactions—not long blocks of adventure text.

- Left panel: crew reports, ship status, engineering updates, and internal management.
- Right panel: external communications, diplomacy, tactical controls, captain’s log, save/load, and settings.
- Both panels can be open simultaneously.
- Either panel can remain closed.
- A closed panel highlights when something needs attention.
- No notification beeps, forced panel opening, or automatic interruption.

The player gives orders as captain; the crew carries them out.

## 2. Time and attention

The rule is now clear:

- Opening panels does not pause the game.
- Reading reports or conversations does not pause the game.
- Incoming communications and contextual prompts do not pause the game.
- The existing manual pause command remains available.
- There is no player-controlled fast-forward for uneventful travel.

“Nothing pauses the game” means no automatic pauses from interactions—not removal of the player’s deliberate pause command.

Travel modes are:

| Map | Propulsion |
|---|---|
| Galaxy | Warp |
| Solar system | Impulse |

## 3. Opening sequence and first objective

Your latest description replaces the earlier assumption that the ship arrives severely disabled.

### Prologue

A new prototype starship is preparing to depart space dock for the first test of its quantum trajectory drive. After years of development, the plan is to leave the home solar system and make a 100-light-year jump.

The quantum accident sends it to Andromeda instead. The player learns what caused the accident; this is not a mystery we withhold.

The crew determines that the conditions cannot be reproduced to return home. Andromeda is now their home.

How we present the prologue—short scenes, text snippets, or a combination—remains open.

### Arrival condition

The ship arrives slightly damaged but operational:

- Shields are completely offline.
- Other essential systems work.
- Minor repairs are needed.
- Restoring shields requires material the ship does not have aboard.

### First mission: repairs and resupply

1. Locate a nearby suitable solar system.
2. Enter and investigate it.
3. Find and collect the missing repair material.
4. Order engineering to restore the shields and perform minor repairs.
5. Continue surveying and exploring.

We have not yet selected the exact repair material or quantities.

## 4. Ship management: command, not micromanagement

These decisions are confirmed:

- The captain orders repairs.
- Engineering performs the work automatically.
- Repairs do not require manually assigning particular crew members.
- Routine maintenance is automatic when supplies are available.
- Power management uses operational priorities rather than detailed allocation to every subsystem.
- Food consumption and ordinary maintenance impose a very small ongoing cost.
- Distance traveled consumes fuel.
- Combat can damage individual subsystems, creating repair requirements.

The precise clock for the small food and maintenance costs remains unspecified. We should not silently choose real-world time, simulation time, or distance for those.

Crew recommendations and warnings beyond basic reporting remain for the later crew-system discussion.

## 5. Planet approach and interaction

When the ship approaches a planet closely enough, it automatically enters a local orbit.

- The ship follows the planet while orbiting it.
- This is an assisted gameplay behavior, not a requirement for a full gravity simulation.
- The player can break orbit by steering away with the arrow keys.
- There is no separate mandatory “leave orbit” menu action.

Planned activities include:

- Scanning planets and moons.
- Collecting fuel and other resources in space.
- Mining asteroids.
- Sending away teams.
- Trading with inhabited worlds.
- Repairing and resupplying at friendly planets or facilities.

Their detailed interaction mechanics remain to be designed.

## 6. Combat, economics, and crew

### Combat boundaries

Ship-to-ship combat happens only inside solar systems.

The galaxy remains a travel map. Galactic hazards are a separate planned system, not permission to add galaxy-map combat.

Combat mechanics will be discussed later.

### Economy

A barter system is confirmed for cargo, materials, resources, and related exchanges.

Ownership or territorial management is not being added as a player-management system.

### Crew

Every crew member will be tracked individually. The roster belongs in the left panel and includes:

- Name and rank.
- Skills and experience.
- Morale.
- Fatigue.
- Injuries.
- Promotion eligibility.

The captain has five principal officers:

1. First officer.
2. Engineering officer.
3. Science officer.
4. Tactical officer.
5. Helmsman.

Lower-ranking officers can be promoted to replace officers who are lost. Specific ranks for those positions have not been finalized.

Crew losses use conditional randomness, with factors such as rank, injuries, and mission outcome—not an identical arbitrary chance for everyone.

Alien crew recruitment is planned.

Two important safeguards are confirmed:

- The player’s ship will never be destroyed.
- The player will never lose all crew.

How the game handles severe defeat or prevents an unrecoverable situation remains for later discussion.

## 7. Discovery without covering the galaxy

The galaxy artwork remains visible. There is no visual fog-of-war layer covering it.

However, all 25 destinations are not revealed as known systems from the start.

That separates two things:

- Seeing the galaxy.
- Knowing where its destinations are and what they contain.

Systems can be discovered through exploration or information that directs the player to them. Detailed properties remain unknown until scanned.

Alien territorial borders will not be drawn on the galaxy map.

Hazards will have detectable surrounding areas so the crew and player can recognize danger ahead. Exact detection and warning mechanics remain open.

## 8. Solar-system information card

The star’s proximity popup becomes a compact system information card.

It can display:

- Discovery status.
- Scan status.
- Planet count, when known.
- Habitable-world information, when known.
- Known alien inhabitants and their disposition.
- Previously scanned resources.
- An “Enter solar system” action.

Unknown information must remain marked as unknown rather than revealing the generated system’s hidden data.

The card stays non-blocking, does not pause gameplay, and disappears when the ship leaves range.

## 9. Implementation order

The immediate priority is **the new two-panel interface**.

### First: inspect and replace the current UI

We need to identify the existing interface, input handling, manual pause, and game-loop connections before replacing anything.

The first UI pass should provide:

- Independent left and right sliding panels.
- Both panels open at once.
- Quiet unread-message highlighting.
- Compact report and interaction areas.
- Clearly labeled sections for future systems.
- No automatic pausing.
- Preservation of ship controls, manual pause, and the completed galaxy.

Sections whose mechanics do not exist yet should be visibly unavailable or clearly identified—not presented as working systems.

### Next: connect system discovery and entry

After the UI foundation:

- Destination discovery state.
- Proximity information card.
- Enter-system action.
- System-view transition and return.

### Then: generate and render a solar system

I researched the official Three.js guidance. Its scene-graph tutorial specifically demonstrates a solar-system hierarchy with separate orbital nodes for planets and moons. That supports independent orbital motion and body rotation without accidentally applying a star’s scale to its planets. [threejs](https://threejs.org/manual/pages/scenegraph.html)

The documented approach fits our plan: orbital groups on the ship’s flight plane, separately rotating planet meshes, and moon-orbit groups attached to their parent planet’s moving position. For asteroid populations, Three.js provides instanced meshes; its documentation also covers disposing of their GPU resources when they are no longer needed. [threejs](https://threejs.org/docs/pages/InstancedMesh.html)

The official responsive-design guidance also supports sizing the canvas through CSS while keeping the renderer and camera synchronized with its displayed dimensions—important when designing the side-panel interface around the existing game view. [threejs](https://threejs.org/manual/pages/responsive.html)

**Next file needed:** please send the current complete file that builds your visible UI—`index.html` if that is where it lives. I’ll inspect it first, preserve the existing gameplay connections, and continue with one complete replacement file at a time.


  The routine
powershell
cd 'D:\APP-DEV\STAR TREK GAME ANDROMEDA PROJECT\andromeda-threejs\Andromeda Project V4'
git status --short
git add -A
git commit -m "Short note about what changed"
git push origin main
Run it from the project folder. The cd line takes you there.

Look at git status --short first. It lists what will be uploaded. Files marked M are modified, ?? are new, and D are deleted.

Write your own commit message. Replace the text in quotes with a short note, like "Fix asteroid flicker".

Wait about 30 seconds after the push. The site updates once the Actions run turns green. Press Ctrl+F5 to bypass your browser's cache.

Before you push
Test your changes locally first with npm run dev. A push goes live, so a broken change would break the public site until you fix it.

The .gitignore keeps node_modules, dist, .bak and .orig files out of the upload. Files like patch-rocks.ps1 and andromeda-scan.txt aren't ignored, except the scan file. If you don't want a stray file uploaded, check git status --short before you commit.





#   S t a r - T r e k - A n d r o m e d a - 
 
 