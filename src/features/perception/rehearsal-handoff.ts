import type { PerceptionResult } from './model';

const PERCEPTION_REHEARSAL_HANDOFF_PREFIX = 'Forefelt Human Preview rehearsal handoff:\n';

export function isPerceptionRehearsalHandoff(value: string): boolean {
  return value.startsWith(PERCEPTION_REHEARSAL_HANDOFF_PREFIX);
}

export function buildPerceptionRehearsalHandoff(result: PerceptionResult): string {
  return [
    'Forefelt Human Preview rehearsal handoff:',
    JSON.stringify({
      originalSubmission: {
        versionA: result.contentA,
        versionB: result.contentB,
        contentType: result.contentType,
        question: result.question,
        media:
          result.media.length > 0
            ? result.media.map((item) => ({
                kind: item.kind,
                option: item.option,
                width: item.width,
                height: item.height,
              }))
            : [],
      },
      inferredContext: result.inferredContext,
      userObjective: result.userObjective,
      humanPreview: {
        sampleSize: result.sampleSize,
        audience: result.audience,
        reactions: result.options.map((option) => ({
          id: option.id,
          label: option.label,
          count: option.count,
          percentage: option.percentage,
        })),
      },
      rehearsalInstruction: 'Simulate the likely counterpart response. Do not coach during the rehearsal.',
    }),
  ].join('\n');
}

export function summarizePerceptionRehearsalHandoff(value: string): string {
  if (!isPerceptionRehearsalHandoff(value)) return value;

  try {
    const parsed = JSON.parse(value.slice(PERCEPTION_REHEARSAL_HANDOFF_PREFIX.length)) as {
      originalSubmission?: {
        versionA?: unknown;
        versionB?: unknown;
        contentType?: unknown;
        question?: unknown;
      };
      inferredContext?: unknown;
      userObjective?: unknown;
    };
    const parts = [
      typeof parsed.inferredContext === 'string' ? `Context: ${parsed.inferredContext}` : null,
      typeof parsed.userObjective === 'string' ? `Objective: ${parsed.userObjective}` : null,
      typeof parsed.originalSubmission?.versionA === 'string'
        ? `Submission: ${parsed.originalSubmission.versionA}`
        : null,
      typeof parsed.originalSubmission?.versionB === 'string'
        ? `Alternative: ${parsed.originalSubmission.versionB}`
        : null,
      parsed.originalSubmission?.contentType === 'image' && typeof parsed.originalSubmission.question === 'string'
        ? `Ask: ${parsed.originalSubmission.question}`
        : null,
    ].filter((part): part is string => Boolean(part));
    return parts.join('. ').slice(0, 500);
  } catch {
    return value.slice(0, 500);
  }
}
