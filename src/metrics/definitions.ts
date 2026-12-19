import type { CameraAngle } from '../storage/types';
import type { MetricId } from './metrics';

export interface MetricDef {
  label: string;
  unit: '°' | 'cm' | 's' | ':1' | '×' | '';
  /** Which camera angles produce this metric. */
  angles: CameraAngle[];
  /** One-line explanation in plain words, shown under the value. */
  help: string;
}

export const METRICS: Record<MetricId, MetricDef> = {
  tempoRatio: { label: '節奏（上桿：下桿）', unit: ':1', angles: ['dtl', 'faceOn'], help: '職業選手約 3:1（不含頂點停頓）' },
  backswingSec: { label: '上桿時間', unit: 's', angles: ['dtl', 'faceOn'], help: '從站位到上桿頂點' },
  topPauseSec: { label: '頂點停頓', unit: 's', angles: ['dtl', 'faceOn'], help: '上桿到頂後停住多久才開始下桿' },
  downswingSec: { label: '下桿時間', unit: 's', angles: ['dtl', 'faceOn'], help: '從開始下桿到擊球' },
  sequenceOk: { label: '動力鏈順序', unit: '', angles: ['dtl', 'faceOn'], help: '骨盆 → 軀幹 → 手臂 → 手（估算中）' },

  spineAngleAddress: { label: '站位脊椎前傾', unit: '°', angles: ['dtl'], help: '準備姿勢上身往前彎的角度' },
  spineAngleChange: { label: '擊球時脊椎角度變化', unit: '°', angles: ['dtl'], help: '負值＝身體站起來了' },
  hipThrustCm: { label: '擊球時臀部往前推', unit: 'cm', angles: ['dtl'], help: '正值＝臀部往球的方向衝' },
  headRiseTopCm: { label: '頂點時頭部上下', unit: 'cm', angles: ['dtl'], help: '正值＝頭抬高，負值＝下沉' },
  headRiseImpactCm: { label: '擊球時頭部上下', unit: 'cm', angles: ['dtl'], help: '正值＝頭抬高，負值＝下沉' },
  handPathCm: { label: '下桿手部路徑', unit: 'cm', angles: ['dtl'], help: '正值＝比上桿路徑更外側（由外往內）' },
  rightKneeStraighten: { label: '上桿右膝打直', unit: '°', angles: ['dtl'], help: '正值＝右膝變直了' },

  headSwayTopCm: { label: '頂點時頭部左右晃', unit: 'cm', angles: ['faceOn'], help: '正值＝往右（遠離目標）' },
  headSwayImpactCm: { label: '擊球時頭部左右晃', unit: 'cm', angles: ['faceOn'], help: '正值＝往右（遠離目標）' },
  hipShiftCm: { label: '擊球時重心轉移', unit: 'cm', angles: ['faceOn'], help: '正值＝臀部移向目標方向' },
  stanceRatio: { label: '站距', unit: '×', angles: ['faceOn'], help: '兩腳寬度是肩寬的幾倍' },
  shoulderTurn: { label: '肩膀轉動（估算）', unit: '°', angles: ['faceOn'], help: '上桿頂點時肩膀轉了幾度' },
  hipTurn: { label: '臀部轉動（估算）', unit: '°', angles: ['faceOn'], help: '上桿頂點時臀部轉了幾度' },
  xFactor: { label: 'X-Factor（估算）', unit: '°', angles: ['faceOn'], help: '肩膀比臀部多轉的角度' },
  leadArmTop: { label: '頂點左手臂', unit: '°', angles: ['faceOn'], help: '180°＝完全伸直' },
};

export function formatMetric(id: MetricId, value: number): string {
  const d = METRICS[id];
  if (id === 'sequenceOk') return value ? '正確' : '需改善';
  const sign = (d.unit === 'cm' || id === 'spineAngleChange' || id === 'rightKneeStraighten') && value > 0 ? '+' : '';
  const shown = d.unit === 's' ? value.toFixed(2) : String(value);
  return `${sign}${shown}${d.unit === '×' ? ' 倍' : d.unit}`;
}
