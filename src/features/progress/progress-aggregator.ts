import type { TrainingHistory } from '@/features/rehearsal/training-repository';
import type { SkillDimension } from '@/features/situation/model';

const skills: SkillDimension[] = [
  'assertiveness',
  'boundaries',
  'conflict',
  'group_entry',
  'initiation',
  'listening',
  'phone_calls',
  'professional_communication',
  'sustaining_conversation',
];

export type ProgressSkill = {
  skill: SkillDimension;
  rehearsalCount: number;
  realWorldCount: number;
  evidenceCount: number;
  status: 'strongest' | 'growing' | 'needs_reps';
};

export type ProgressSnapshot = {
  totalRehearsals: number;
  totalRealWorldReps: number;
  repsThisWeek: number;
  completionRate: number | null;
  weeklyRepCounts: number[];
  skillMap: ProgressSkill[];
  improving: string[];
  recurringPatterns: string[];
  recentReps: {
    id: string;
    title: string;
    skill: SkillDimension;
    summary: string;
    completed: boolean;
    completedAt: string;
  }[];
  recommendation: { title: string; reason: string } | null;
};

function startOfWeek(date: Date) {
  const result = new Date(date);
  const weekday = (result.getDay() + 6) % 7;
  result.setDate(result.getDate() - weekday);
  result.setHours(0, 0, 0, 0);
  return result;
}

function countValues<T extends string>(values: T[]) {
  const counts = new Map<T, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  return counts;
}

function distinct(values: string[], maximum: number) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLocaleLowerCase();
    if (!value.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, maximum);
}

export function aggregateProgress(history: TrainingHistory, now = new Date()): ProgressSnapshot {
  const reps = history.realWorldReps.filter((rep) => rep.attempted);
  const ratedReps = reps.filter((rep) => rep.missionCategory !== 'legacy');
  const thisWeek = startOfWeek(now).getTime();
  const weeklyRepCounts = Array.from({ length: 4 }, (_, index) => {
    const start = thisWeek - (3 - index) * 7 * 24 * 60 * 60 * 1000;
    const end = start + 7 * 24 * 60 * 60 * 1000;
    return reps.filter((rep) => {
      const value = new Date(rep.completedAt).getTime();
      return value >= start && value < end;
    }).length;
  });

  const needCounts = countValues(
    reps.map((rep) => rep.newTrainingNeed).filter((value): value is SkillDimension => Boolean(value)),
  );
  const scored = skills.map((skill) => {
    const skillRehearsals = history.rehearsals.filter((item) => item.targetSkill === skill);
    const skillReps = reps.filter((item) => item.targetSkill === skill);
    const evidenceCount = skillReps.reduce((sum, item) => sum + item.relevantSkillEvidence.length, 0);
    return {
      skill,
      rehearsalCount: skillRehearsals.length,
      realWorldCount: skillReps.length,
      evidenceCount,
      needCount: needCounts.get(skill) ?? 0,
    };
  });
  const strongestSkill = [...scored].sort(
    (a, b) => b.evidenceCount + b.realWorldCount - (a.evidenceCount + a.realWorldCount),
  )[0];
  const growingSkill = [...scored]
    .filter((item) => item.skill !== strongestSkill?.skill)
    .sort((a, b) => b.evidenceCount - a.evidenceCount)[0];
  const needsSkill = [...scored].sort(
    (a, b) => b.needCount - a.needCount || a.realWorldCount - b.realWorldCount,
  )[0];

  const recentReps = [...reps]
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
    .slice(0, 4);
  const improving = distinct(scored.flatMap((item) => {
    const skillReps = reps.filter((rep) => rep.targetSkill === item.skill);
    if (skillReps.length >= 2 && skillReps.at(-1)!.confidence > skillReps[0]!.confidence) {
      return [`Your reported confidence in ${readableSkill(item.skill).toLocaleLowerCase()} is moving up.`];
    }
    if (item.evidenceCount >= 2) {
      return [`${readableSkill(item.skill)} has repeated positive evidence.`];
    }
    return [];
  }), 3);
  const patternCounts = countValues(recentReps.flatMap((rep) => rep.whatDidnt.map((item) => item.toLocaleLowerCase())));
  const recurringPatterns = distinct([
    ...recentReps.flatMap((rep) => rep.whatDidnt.filter((item) => (patternCounts.get(item.toLocaleLowerCase()) ?? 0) >= 2)),
    ...[...needCounts.entries()]
      .filter(([, count]) => count >= 2)
      .map(([skill]) => `${readableSkill(skill)} keeps showing up as a practice need.`),
  ], 3);
  const latestRecommendation = recentReps.find((rep) => rep.nextMove || rep.recommendedPracticeType);
  const reportRecommendation = [...history.rehearsals]
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
    .flatMap((report) => report.nextPractice.map((title) => ({ title, reason: `Based on your ${report.scenarioTitle} rehearsal.` })))[0];

  return {
    totalRehearsals: history.rehearsals.length,
    totalRealWorldReps: reps.length,
    repsThisWeek: weeklyRepCounts[3] ?? 0,
    completionRate: ratedReps.length
      ? Math.round((ratedReps.filter((rep) => rep.completed).length / ratedReps.length) * 100)
      : null,
    weeklyRepCounts,
    skillMap: scored
      .filter((item) => item.rehearsalCount || item.realWorldCount || item.needCount)
      .map(({ needCount: _needCount, ...item }): ProgressSkill => ({
        ...item,
        status:
          item.skill === needsSkill?.skill && needsSkill.needCount > 0
            ? 'needs_reps'
            : item.skill === strongestSkill?.skill
              ? 'strongest'
              : item.skill === growingSkill?.skill
                ? 'growing'
                : 'needs_reps',
      }))
      .sort((a, b) => b.realWorldCount + b.evidenceCount - (a.realWorldCount + a.evidenceCount))
      .slice(0, 5),
    improving,
    recurringPatterns,
    recentReps: recentReps.map((rep) => ({
      id: rep.id,
      title: rep.scenarioTitle,
      skill: rep.targetSkill,
      summary: rep.summary,
      completed: rep.completed,
      completedAt: rep.completedAt,
    })),
    recommendation: latestRecommendation
      ? {
          title: latestRecommendation.recommendedPracticeType
            ? readablePractice(latestRecommendation.recommendedPracticeType)
            : latestRecommendation.nextMove ?? '',
          reason: latestRecommendation.recommendationReason ?? 'This is the clearest next move in your recent evidence.',
        }
      : reportRecommendation ?? null,
  };
}

export function readableSkill(skill: SkillDimension) {
  return skill.replaceAll('_', ' ').replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

function readablePractice(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/gu, (letter) => letter.toUpperCase());
}
