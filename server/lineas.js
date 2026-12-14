import { evaluar } from './risk.js';

/** Campos derivados de una línea IPERC según la metodología (se guardan para consultas y exportaciones). */
export function camposCalculados(cfg, l) {
  const ini = evaluar(cfg, l.prob_codigo, l.sev_codigo);
  const res = evaluar(cfg, l.prob_res_codigo, l.sev_res_codigo);
  return {
    nivel_clave: ini?.nivel_clave ?? null,
    nivel_numero: ini?.numero ?? null,
    nivel_score: ini?.score ?? null,
    nivel_res_clave: res?.nivel_clave ?? null,
    nivel_res_numero: res?.numero ?? null,
    nivel_res_score: res?.score ?? null,
  };
}

export const CAMPOS_TEXTO = ['proceso_texto', 'actividad_texto', 'peligro_texto', 'riesgo', 'consecuencia', 'controles_existentes', 'justificacion'];
