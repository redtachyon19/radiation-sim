import type { Sex } from '../../body/model/anatomy.ts';
import type { Beam, Modality } from '../model/beam.ts';
import type { CaseId } from '../model/cases.ts';
import type { Agreement, StructureDose } from '../model/plan.ts';

export interface PlanRequest {
  id: number; sex: Sex; case: CaseId; modality: Modality; beams: Record<Modality, Beam[]>; margins: Record<Modality, number>;
}

export interface PlanSide { structures: StructureDose[]; bodyDose: number; hotSpot: number; along: Float32Array }

export interface PlanReply {
  kind: 'plan'; id: number; dose: Float32Array; factors: number[]; sides: Record<Modality, PlanSide>; distance: Float32Array; milliseconds: number;
}

export interface AssessRequest { kind: 'assess'; id: number; monteCarlo: Float32Array; fast: Float32Array; sex: Sex; case: CaseId }
export interface AssessReply { kind: 'assess'; id: number; agreement: Agreement; structures: StructureDose[]; hotSpot: number }

export interface BatchRequest { run: number; sex: Sex; case: CaseId; modality: Modality; beams: Beam[]; margin: number; factors: number[]; histories: number; seed: number }
export interface BatchReply { run: number; dose: Float32Array }
