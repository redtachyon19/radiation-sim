import type { Sex } from '../../body/model/anatomy.ts';
import type { PelvisState } from '../../body/model/presets.ts';
import type { Beam, Modality } from '../model/beam.ts';
import type { CaseId } from '../model/cases.ts';
import type { Agreement, StructureDose } from '../model/plan.ts';

export interface PatientChoice { sex: Sex; case: CaseId; pelvis: PelvisState; titanium: boolean }

export interface PlanRequest extends PatientChoice {
  id: number; modality: Modality; beams: Record<Modality, Beam[]>; margins: Record<Modality, number>; total: number;
}

export interface PlanSide { structures: StructureDose[]; bodyDose: number; along: Float32Array }

export interface PlanReply {
  kind: 'plan'; id: number; dose: Float32Array; factors: number[]; sides: Record<Modality, PlanSide>; distance: Float32Array; milliseconds: number;
}

export interface AssessRequest extends PatientChoice { kind: 'assess'; id: number; total: number; monteCarlo: Float32Array; fast: Float32Array }
export interface AssessReply { kind: 'assess'; id: number; agreement: Agreement; structures: StructureDose[] }

export interface BatchRequest extends PatientChoice { run: number; modality: Modality; beams: Beam[]; margin: number; factors: number[]; histories: number; seed: number }
export interface BatchReply { run: number; dose: Float32Array }
