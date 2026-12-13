/**
 * Localized disclosure for Dashboard's intentionally bounded activity sample.
 * Keep this text close to the sampling contract in DashboardView / dashboardStats.
 */
const NOTES: Record<string, string> = {
  en: 'Data scope: activity metrics use at most 100 log entries per bot. Router decisions count only entries explicitly marked as routing decisions.',
  vi: 'Phạm vi dữ liệu: các chỉ số hoạt động chỉ dùng tối đa 100 mục nhật ký mỗi bot. Quyết định định tuyến chỉ đếm mục được đánh dấu rõ ràng là quyết định định tuyến.',
  zh: '数据范围：活动指标每个机器人最多使用 100 条日志。路由决策仅统计明确标记为路由决策的日志条目。',
  ja: 'データ範囲：アクティビティ指標はボットごとに最大100件のログを使用します。ルーティング判断は、ルーティング判断として明示的に記録された項目のみを数えます。',
  es: 'Alcance de los datos: las métricas de actividad usan como máximo 100 entradas de registro por bot. Las decisiones de enrutamiento solo cuentan entradas marcadas explícitamente como tales.',
  fr: 'Périmètre des données : les indicateurs d’activité utilisent au maximum 100 entrées de journal par bot. Les décisions de routage ne comptent que les entrées explicitement marquées comme telles.',
};

/** Return the scope disclosure for a supported locale, defaulting to English. */
export function dashboardScopeNote(locale: string): string {
  return NOTES[locale] ?? NOTES.en!;
}
