import {
  AlarmConditionOperator,
  AlarmItem,
  AlarmLevelLabel,
  AlarmRule,
  AlarmRuleVersionRecord,
  AlarmTriggerCondition,
} from '../types/deer';

export type RuleConditionSource = Pick<
  AlarmRule | AlarmRuleVersionRecord['snapshot'],
  'conditionField' | 'operator' | 'threshold' | 'unit' | 'conditions'
>;

/**
 * 获取策略的全部判定条件（兼容旧版单条件字段与新版多条件数组，逻辑关系恒为「或」）
 */
export function getRuleConditions(rule: RuleConditionSource): AlarmTriggerCondition[] {
  if (rule.conditions && rule.conditions.length > 0) {
    return rule.conditions.map((c, idx) => ({
      id: c.id || `cond-${idx + 1}`,
      conditionField: c.conditionField,
      operator: c.operator,
      threshold: c.threshold,
      unit: c.unit,
    }));
  }
  if (!rule.conditionField) return [];
  return [
    {
      id: 'cond-1',
      conditionField: rule.conditionField,
      operator: rule.operator,
      threshold: rule.threshold,
      unit: rule.unit,
    },
  ];
}

export function formatSingleCondition(cond: {
  conditionField: string;
  operator: AlarmConditionOperator | string;
  threshold: number | string;
  unit: string;
}): string {
  return `${cond.conditionField} ${cond.operator} ${cond.threshold}${cond.unit}`;
}

/**
 * 格式化策略条件文本：多个并行条件以「 或 」连接
 */
export function formatRuleConditionsText(rule: RuleConditionSource): string {
  const list = getRuleConditions(rule);
  if (list.length === 0) return '-';
  return list.map((c) => formatSingleCondition(c)).join(' 或 ');
}

/**
 * 格式化策略规则值文本（供导出等场景使用）
 */
export function formatRuleValuesText(rule: RuleConditionSource): string {
  const list = getRuleConditions(rule);
  if (list.length === 0) return '-';
  if (list.length === 1) {
    const c = list[0];
    return `${c.operator} ${c.threshold}${c.unit}`;
  }
  return list.map((c) => `${c.conditionField} ${c.operator} ${c.threshold}${c.unit}`).join(' 或 ');
}

export function serializeConditionsForDiff(rule: RuleConditionSource): string {
  return getRuleConditions(rule)
    .map((c) => `${c.conditionField}|${c.operator}|${c.threshold}|${c.unit}`)
    .join('||');
}

export function alarmLevelToLabel(level: AlarmItem['level']): AlarmLevelLabel {
  if (level === 'CRITICAL') return '高';
  if (level === 'WARNING') return '中';
  return '低';
}

export function labelToAlarmLevel(label: AlarmLevelLabel): AlarmItem['level'] {
  if (label === '高') return 'CRITICAL';
  if (label === '中') return 'WARNING';
  return 'INFO';
}

export function getNextEscalationLevel(label: AlarmLevelLabel): AlarmLevelLabel | null {
  if (label === '低') return '中';
  if (label === '中') return '高';
  return null;
}

/**
 * 按策略对应告警等级解析应推送的通知对象（若未配置则降级回退）
 */
export function resolveRulePushTargets(
  rule: Pick<AlarmRule, 'alarmLevel' | 'escalations'>,
  levelLabel: AlarmLevelLabel = rule.alarmLevel,
  fallbackTarget?: string
): string[] {
  const matched = rule.escalations?.find(
    (e) => e.level === levelLabel && e.target && e.target.trim().length > 0
  );
  if (matched) return [matched.target.trim()];
  const firstNonEmpty = rule.escalations?.find((e) => e.target && e.target.trim().length > 0);
  if (firstNonEmpty) return [firstNonEmpty.target.trim()];
  return fallbackTarget ? [fallbackTarget] : [];
}

/**
 * 计算策略指定告警等级的升级倒计时毫秒数（高一级无升级返回 null）
 */
export function getRuleEscalationCountdownMs(
  rule: Pick<AlarmRule, 'escalations'>,
  levelLabel: AlarmLevelLabel
): { ms: number; label: string } | null {
  if (levelLabel === '高') return null;
  const esc = rule.escalations?.find((e) => e.level === levelLabel);
  if (!esc || !esc.countdownValue || esc.countdownValue <= 0) return null;
  const unit = esc.countdownUnit || '分钟';
  const multiplier = unit === '秒' ? 1000 : unit === '小时' ? 3600 * 1000 : 60 * 1000;
  return {
    ms: esc.countdownValue * multiplier,
    label: `${esc.countdownValue}${unit}`,
  };
}

/**
 * 判断策略当前是否处于生效周期内（含自定义起止日期与每日轮询时间点）
 */
export function isRuleWithinEffectiveCycle(
  rule: Pick<
    AlarmRule,
    | 'strategyType'
    | 'effectiveCycle'
    | 'customStartDate'
    | 'customEndDate'
    | 'customPollingTimes'
  >,
  now: Date = new Date()
): boolean {
  if (rule.effectiveCycle !== 'custom') return true;
  const pad = (n: number) => String(n).padStart(2, '0');
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (rule.customStartDate && todayStr < rule.customStartDate) return false;
  if (rule.customEndDate && todayStr > rule.customEndDate) return false;

  if (
    rule.strategyType === '鹿只运动步数异常告警' &&
    rule.customPollingTimes &&
    rule.customPollingTimes.length > 0
  ) {
    const nowHHmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const hasReachedPollingPoint = rule.customPollingTimes.some((t) => nowHHmm >= t);
    if (!hasReachedPollingPoint) return false;
  }

  return true;
}

export function formatAlarmChannelsText(channels?: AlarmItem['channel']): string {
  if (!channels || channels.length === 0) return '站内通知';
  return channels
    .map((ch) => (ch === 'SMS' ? '短信通知' : ch === 'WECHAT' ? '微信通知' : '站内通知'))
    .join('、');
}
