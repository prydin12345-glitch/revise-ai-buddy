import { expect, it } from 'vitest';
import { hasAssessedTask } from '../functions/_shared/question-contract-validator';

it.each([
  String.raw`Express $\frac{x + 17}{(2x - 1)(x + 3)}$ in partial fractions.`,
  'Expand and simplify $(x+3)^2$.', 'Differentiate $f(x)$ with respect to $x$.',
  'Rationalise the denominator.', 'Verify the stated result.', 'Rearrange the equation.',
  'Substitute $x=5$ into the equation.', 'Integrate the function.',
  'Exprimer la distance en mètres.', 'Exprese la distancia en metros.',
  'Dériver la fonction.', 'Derive la función.',
])('detects the instruction %s', task => expect(hasAssessedTask(task)).toBe(true));

it.each(['Express ...','Express trains run every hour.', 'The participants express their opinions.',
  'A train leaves the station.', 'Dériver ...','La función es continua.'])(
  'rejects narrative or incomplete text %s', task => expect(hasAssessedTask(task)).toBe(false));
