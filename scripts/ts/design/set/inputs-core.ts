/**
 * DesignSet 下游 Design 依据（check-inputs / record-inputs）薄再导出层（4.3.0 T-1 拆分）。
 */

export { validateProvenance } from "./inputs-validate-core.ts";
export { runDesignSetCheckInputs } from "./inputs-check-core.ts";
export {
  resolveAutoRecordInputs,
  runDesignSetRecordInputs,
  type AutoRecordInputsOptions,
  type RecordInputsOptions,
} from "./inputs-record-core.ts";
