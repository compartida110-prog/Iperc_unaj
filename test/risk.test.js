import test from 'node:test';
import assert from 'node:assert/strict';
import { configMatriz5x5, configProducto, evaluar, validarConfig, revisarLinea } from '../server/risk.js';

// Diapositiva 14 del material del docente: [probabilidad A..E] por severidad 1..5 -> [numero, nivel]
const ESPERADO = {
  1: [[1, 'ALTO'], [2, 'ALTO'], [4, 'ALTO'], [7, 'ALTO'], [11, 'MEDIO']],
  2: [[3, 'ALTO'], [5, 'ALTO'], [8, 'ALTO'], [12, 'MEDIO'], [16, 'BAJO']],
  3: [[6, 'ALTO'], [9, 'MEDIO'], [13, 'MEDIO'], [17, 'BAJO'], [20, 'BAJO']],
  4: [[10, 'MEDIO'], [14, 'MEDIO'], [18, 'BAJO'], [21, 'BAJO'], [23, 'BAJO']],
  5: [[15, 'MEDIO'], [19, 'MEDIO'], [22, 'BAJO'], [24, 'BAJO'], [25, 'BAJO']],
};

test('la matriz 5x5 coincide con las 25 celdas de la diapositiva 14', () => {
  const cfg = configMatriz5x5();
  let n = 0;
  for (const [s, fila] of Object.entries(ESPERADO)) {
    fila.forEach(([numero, nivel], i) => {
      const r = evaluar(cfg, 'ABCDE'[i], s);
      assert.equal(r.numero, numero, `celda ${'ABCDE'[i]}${s}`);
      assert.equal(r.nivel_clave, nivel, `nivel ${'ABCDE'[i]}${s}`);
      n++;
    });
  }
  assert.equal(n, 25);
  assert.deepEqual(validarConfig(cfg), []);
});

test('la prioridad es única del 1 al 25', () => {
  const cfg = configMatriz5x5();
  const nums = Object.values(cfg.celdas).map((c) => c.numero).sort((a, b) => a - b);
  assert.deepEqual(nums, Array.from({ length: 25 }, (_, i) => i + 1));
});

test('R = P x S con umbral 15 como crítico', () => {
  const cfg = configProducto();
  assert.equal(evaluar(cfg, 'A', '1').numero, 25);
  assert.equal(evaluar(cfg, 'A', '1').nivel_clave, 'ALTO');
  assert.equal(evaluar(cfg, 'C', '2').numero, 12);
  assert.equal(evaluar(cfg, 'C', '2').nivel_clave, 'MEDIO');
  assert.equal(evaluar(cfg, 'C', '1').numero, 15);
  assert.equal(evaluar(cfg, 'C', '1').nivel_clave, 'ALTO');
  assert.equal(evaluar(cfg, 'E', '5').nivel_clave, 'BAJO');
  assert.deepEqual(validarConfig(cfg), []);
});

test('combinaciones inválidas devuelven null', () => {
  const cfg = configMatriz5x5();
  assert.equal(evaluar(cfg, 'Z', '1'), null);
  assert.equal(evaluar(cfg, 'A', '9'), null);
  assert.equal(evaluar(cfg, '', ''), null);
});

test('reglas de negocio: residual mayor exige justificación; alto sin control alerta', () => {
  const cfg = configMatriz5x5();
  const base = { prob_codigo: 'C', sev_codigo: '4', prob_res_codigo: 'A', sev_res_codigo: '1' };
  assert.equal(revisarLinea(cfg, base, []).errores.length, 1);
  assert.equal(revisarLinea(cfg, { ...base, justificacion: 'Cambió el proceso' }, []).errores.length, 0);
  const alto = { prob_codigo: 'A', sev_codigo: '1' };
  assert.equal(revisarLinea(cfg, alto, []).alertas[0].codigo, 'alto_sin_control');
  const soloEpp = revisarLinea(cfg, alto, [{ jerarquia: 'epp', descripcion: 'Guantes', existente: false }]);
  assert.equal(soloEpp.alertas[0].codigo, 'solo_epp_admin');
  const conIng = revisarLinea(cfg, alto, [{ jerarquia: 'ingenieria', descripcion: 'Barrera', existente: false }]);
  assert.equal(conIng.alertas.length, 0);
});

test('suma de índices (formato EPS): límites de los 5 niveles, RS y suma A+B+C+D', async () => {
  const { configSumaIndices, evaluar, validarConfig, probDesdeIndices, limpiarIndices } = await import('../server/risk.js');
  const cfg = configSumaIndices();
  assert.deepEqual(validarConfig(cfg), []);
  // [probabilidad, severidad, producto, nivel, RS] — valores del PDF de la EPS Moyobamba (p. ej. 8 x 2 = 16 «M SI», 9 x 3 = 27 «IT SI», 4 x 1 = 4 «TRIVIAL»)
  for (const [p, s, n, nivel, rs] of [
    ['4', '1', 4, 'TR', false], ['5', '1', 5, 'TO', false], ['8', '1', 8, 'TO', false], ['5', '2', 10, 'M', true], ['8', '2', 16, 'M', true],
    ['9', '2', 18, 'IM', true], ['8', '3', 24, 'IM', true], ['9', '3', 27, 'IT', true], ['12', '3', 36, 'IT', true],
  ]) {
    const r = evaluar(cfg, p, s);
    assert.equal(r.numero, n, `${p}x${s}`);
    assert.equal(r.nivel_clave, nivel, `${p}x${s}`);
    assert.equal(r.significativo, rs, `${p}x${s}`);
  }
  assert.equal(evaluar(cfg, '13', '1'), null);
  assert.equal(probDesdeIndices(cfg, { A: 1, B: 2, C: 1, D: 3 }), '7');
  assert.equal(probDesdeIndices(cfg, { A: 1, B: 2, C: 1 }), null);
  assert.equal(probDesdeIndices(cfg, { A: 1, B: 2, C: 1, D: 4 }), null);
  assert.deepEqual(limpiarIndices(cfg, { A: '2', B: 9, Z: 1 }), { A: 2 });
  // la lista de probabilidades debe cubrir todas las sumas posibles
  const mala = structuredClone(cfg);
  mala.probabilidad = mala.probabilidad.filter((p) => p.codigo !== '7');
  assert.ok(validarConfig(mala).some((e) => /probabilidad 7/.test(e)));
});
