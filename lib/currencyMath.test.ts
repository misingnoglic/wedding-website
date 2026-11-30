import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBackspace,
  applyNumpadInput,
  computeTipAndSplit,
  convertAmount,
  evaluateExpression,
  formatExpressionDisplay,
  formatNumberClean,
  hasBinaryOperator,
} from './currencyMath';

describe('evaluateExpression', () => {
  it('evaluates basic numbers and decimals', () => {
    assert.equal(evaluateExpression('0'), 0);
    assert.equal(evaluateExpression('1250'), 1250);
    assert.equal(evaluateExpression('42.75'), 42.75);
    assert.equal(evaluateExpression('-15.5'), -15.5);
  });

  it('respects operator precedence', () => {
    assert.equal(evaluateExpression('100+50*2'), 200);
    assert.equal(evaluateExpression('500-100/4'), 475);
    assert.equal(evaluateExpression('10+20+30'), 60);
  });

  it('ignores trailing operators and dots while typing', () => {
    assert.equal(evaluateExpression('250+'), 250);
    assert.equal(evaluateExpression('250.'), 250);
    assert.equal(evaluateExpression('100*2/'), 200);
  });

  it('returns null for division by zero or invalid characters', () => {
    assert.equal(evaluateExpression('10/0'), null);
    assert.equal(evaluateExpression('alert(1)'), null);
  });
});

describe('applyNumpadInput', () => {
  it('replaces leading zero and handles 000', () => {
    assert.equal(applyNumpadInput('0', '5'), '5');
    assert.equal(applyNumpadInput('0', '000'), '0');
    assert.equal(applyNumpadInput('5', '000'), '5000');
  });

  it('prevents multiple dots in a single number', () => {
    assert.equal(applyNumpadInput('12.5', '.'), '12.5');
    assert.equal(applyNumpadInput('12.5+3', '.'), '12.5+3.');
    assert.equal(applyNumpadInput('12+', '.'), '12+0.');
  });

  it('replaces consecutive operators cleanly', () => {
    assert.equal(applyNumpadInput('50+', '*'), '50*');
    assert.equal(applyNumpadInput('50*', '-'), '50-');
  });
});

describe('applyBackspace', () => {
  it('resets to 0 when empty or lone minus', () => {
    assert.equal(applyBackspace('5'), '0');
    assert.equal(applyBackspace('-5'), '0');
    assert.equal(applyBackspace('123'), '12');
  });
});

describe('formatExpressionDisplay & helpers', () => {
  it('formats numbers with commas and pretty operators', () => {
    assert.equal(formatExpressionDisplay('1250+500*2'), '1,250 + 500 × 2');
    assert.equal(formatExpressionDisplay('-1000/4'), '−1,000 ÷ 4');
  });

  it('detects binary operators properly', () => {
    assert.equal(hasBinaryOperator('100'), false);
    assert.equal(hasBinaryOperator('-100'), false);
    assert.equal(hasBinaryOperator('100+'), false);
    assert.equal(hasBinaryOperator('100+50'), true);
  });

  it('cleans floating point artifacts', () => {
    assert.equal(formatNumberClean(0.1 + 0.2), '0.3');
  });
});

describe('convertAmount & computeTipAndSplit', () => {
  it('converts MXN to USD and back', () => {
    const rates = { USD: 1, MXN: 20, EUR: 0.9 };
    assert.equal(convertAmount(200, 'MXN', 'USD', rates), 10);
    assert.equal(convertAmount(10, 'USD', 'MXN', rates), 200);
    assert.equal(convertAmount(200, 'MXN', 'EUR', rates), 9);
  });

  it('computes tip and split accurately', () => {
    const res = computeTipAndSplit(1000, 15, 4);
    assert.equal(res.tipAmount, 150);
    assert.equal(res.total, 1150);
    assert.equal(res.perPerson, 287.5);
  });
});
