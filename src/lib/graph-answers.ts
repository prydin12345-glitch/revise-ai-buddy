import { type GraphTransformationResponse, parseGraphResponse } from '@/components/graph/types';
import { fieldHasContent } from '../../supabase/functions/_shared/math-response';

type Parts = GraphTransformationResponse['partAnswers'];
type Fields = Record<string, string | number | boolean>;

// Use the same saved envelope for both the displayed parts and subsequent edits.
export function transformationParts(text: string): Parts {
  const response = parseGraphResponse(text);
  return response?._type === 'graph_transformation' ? response.partAnswers ?? {} : {};
}

export function graphExpressions(parts: Parts = {}, fields: Fields = {}) {
  return [
    ...Object.values(parts).map((part) => part?.textAnswer),
    ...Object.values(fields).filter((value): value is string => typeof value === 'string'),
  ];
}

export function hasGraphEntry(parts: Parts = {}, fields: Fields = {}) {
  return graphExpressions(parts, fields).some((value) =>
    typeof value === 'string' && fieldHasContent(value)
  ) ||
    Object.values(fields).some((value) => typeof value === 'number' || typeof value === 'boolean') ||
    Object.values(parts).some((part) =>
      part?.numericAnswer != null || part?.coordinateAnswer ||
      part?.sketchCurve?.length || part?.sketchPoints?.length || part?.sketchSegments?.length
    );
}
