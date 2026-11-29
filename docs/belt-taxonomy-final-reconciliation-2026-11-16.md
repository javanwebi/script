# Industrial belt taxonomy — final reconciliation (2026-11-16)

## Scope and safety rules

This reconciliation covers industrial belt families and their SKU/menu relationships only. APL polishing/injection machines are equipment, not belt products. They remain in the catalog but must not be assigned to an industrial-belt family/menu path. Do not create a new leaf or force a family into an unrelated approved Excel submenu.

No family, SKU, image, commercial specification, or stock record is deleted by the follow-up migration. Families without an approved, technically defensible menu path remain searchable in the all-products catalog and quarantined from unrelated category pages.

## Live database baseline (read-only audit)

The active database before the final follow-up reports:

| Approved belt menu | Active families | Active family SKUs |
|---|---:|---:|
| Timing | 131 | 1,922 |
| V-Belt | 177 | 4,924 |
| Welded belts | 20 | 108 |
| Conveyor/equipment belt products | 6 | 104 |
| **Current total** | **334** | **7,058** |

The current total includes the APL machinery family (2 SKUs) under the welding-equipment submenu. Removing that non-belt family produces the correct belt-only target of **333 families / 7,056 SKUs**. The conveyor/equipment category then contains 5 families / 102 SKUs.

## Quarantined families

There are 18 PU-welded V-profile families (45 SKUs) whose menu assignments were removed by the preceding correction, but whose legacy `catalog_families` fields still say V-Belt. The follow-up now clears those stale fields to `UNRESOLVED`, with no change to family membership or SKU records.

The separate 22-family quarantine list remains in the catalog and is excluded from belt menu assignments:

- 15 Poly-V PJ/PK/PL families (100 SKUs): no approved Excel submenu/leaf exists.
- 4 AA/K profile families (10 SKUs): no approved leaf exists in the current taxonomy.
- 1 automotive timing family (8 SKUs): outside the industrial-belt taxonomy.
- 1 generic industrial C family (6 SKUs): identity is not sufficiently established.
- 1 APL machinery family (2 SKUs): equipment, not a belt family.

After the follow-up, the expected total without an industrial-belt menu assignment is 40 families: the 18 stale PU-welded families plus these 22 quarantined families.

## Direct SKUs

The audit found 56 active direct SKUs already in the unresolved queue. The follow-up retains those records, places the reviewed XPC SKU under the V-Belt special parent, keeps double-sided timing SKUs at the timing parent level, keeps reviewed special V profiles at their approved parent level, and ensures the BRB direct SKUs remain unresolved. No direct SKU is deleted.

## PVC conveyor split

The production database already contains the PVC conveyor surface split: four distinct surface families, 146 active SKUs, and 146 commercial-spec rows. Those records are not rewritten by this follow-up.

## Implementation and rollback

- `src/data/catalogMenuSemanticGuard.ts` rejects APL polishing/injection equipment and other non-belt items from the belt equipment submenu; explicit belt-welding equipment remains eligible.
- `ops/sql/20261116_belt_family_taxonomy_followup.sql` contains the 31 reviewed family mappings, the 22-family quarantine, the 18 stale-metadata cleanup, and direct-SKU parent assignments.
- Before changing rows, it snapshots 71 family rows, 32 menu-assignment rows, and 35 direct-SKU rows into a private RLS-enabled backup table.
- `ops/sql/20261116_belt_family_taxonomy_followup_rollback.sql` restores those exact fields from that snapshot and retains the backup.
- `ops/deploy-single-port-vps.sh` applies the guarded SQL after the earlier source-verified SKU corrections only when the active production lineage is PFAM-only. Legacy FAM-only and mixed FAM/PFAM catalogs skip these PFAM-only taxonomy/engineering corrections without touching their rows; this skip is non-fatal. The separate three-row FAM welding-equipment direct-SKU projection still runs whenever active FAM source families exist, including mixed lineage, and validates the exact three source-family mappings before writing. Its private backup preserves exact rollback. The 138-row PFAM backup remains the idempotency marker when a PFAM migration has already been applied.
- PGlite integration coverage verifies forward migration, SKU/commercial-row preservation, backup protection, and exact rollback.
- The single-port deploy regression verifies that this one-time migration runs in the correct deployment order and cannot be silently skipped with an incomplete backup.

## 2026-11-17 engineering correction layer

The follow-on engineering migration is applied after the 2026-11-16 menu reconciliation and is independently snapshotted for rollback:

- 103 crowned CRC/TRC variants are assigned the dedicated `conveyor-crowned-crc` division and `FT-BELT-CROWNED-CRC` family type, separate from the 121 heat-welded PU round-belt variants. The ridge-top application is documented; the exact CRC/TRC compound, cord, dimensions and formal standard remain explicitly unverified.
- 15 banded V-belt variants are assigned the separate Banded / Powerband family type and removed from single-belt leaves.
- 31 American wedge variants (3V/5V/8V and VX cogged variants) are separated from metric narrow wedge profiles.
- 139 SWR XPZ/XPA/XPB/XPC variants are identified as raw-edge cogged; series-level catalogue evidence is retained without claiming exact local SKU/length verification. XPZ is assigned to the approved cogged leaf.
- Four AA variants (two SWR and two generic) are identified as Double-V / hexagonal AA using the published AA section definition and DIN 7722 / ISO 5289 reference. The generic items do not inherit SWR-specific evidence.
- 14 direct SKU menu paths are reconciled.
- The migration snapshots 292 variant rows, 19 family rows, 8 menu assignments and 14 direct-SKU rows. Its paired rollback restores those exact rows and fields.

The deploy script runs this engineering layer only after the 2026-11-16 PFAM taxonomy follow-up. It skips legacy FAM-only and mixed FAM/PFAM production databases non-fatally; only a PFAM-only active family lineage is eligible for these PFAM-specific engineering updates. This does not block the separately guarded FAM welding-equipment projection when the three exact FAM source variants remain active.

**Deployment policy:** the pinned deployment script validates the active FAM/PFAM lineage before each migration. On mixed lineage it skips only the PFAM-specific taxonomy and engineering layers, runs the source-verified FAM welding projection when its exact source families are active, then continues through the remaining schema, catalogue, and private canary checks. The PFAM forward migrations retain their private backup markers and paired rollback scripts: `ops/sql/20261117_belt_family_engineering_corrections_rollback.sql` first, then `ops/sql/20261116_belt_family_taxonomy_followup_rollback.sql`; each verifies its exact backup counts before restoring data.
