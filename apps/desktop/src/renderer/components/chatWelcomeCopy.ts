export interface ChatWelcomeCopy {
  kicker: string;
  title: string;
  description: string;
  quickStartLabel: string;
  plan: { title: string; description: string; prompt: string };
  explore: { title: string; description: string; prompt: string };
  code: { title: string; description: string; prompt: string };
}

export const CHAT_WELCOME_LOCALES = ['en', 'es', 'fr', 'ja', 'vi', 'zh'] as const;

const COPY: Record<(typeof CHAT_WELCOME_LOCALES)[number], ChatWelcomeCopy> = {
  en: {
    kicker: 'YOUR LOCAL WORKSPACE',
    title: 'What should we work on, {name}?',
    description: 'Ask a question, explore your project files, or start with a focused prompt.',
    quickStartLabel: 'A few good places to start',
    plan: { title: 'Plan a project', description: 'Turn an idea into milestones and next steps.', prompt: 'Help me turn this idea into a clear project plan with milestones, priorities, and next steps.' },
    explore: { title: 'Explore my workspace', description: 'Find important files and understand how they fit together.', prompt: 'Help me understand this workspace. Identify its key folders and files, then suggest where I should start.' },
    code: { title: 'Review some code', description: 'Find bugs, edge cases, and missing tests.', prompt: 'Review the relevant code for bugs, edge cases, and missing tests. Explain the most important findings first.' },
  },
  es: {
    kicker: 'TU ESPACIO DE TRABAJO LOCAL',
    title: '¿En qué trabajamos hoy, {name}?',
    description: 'Haz una pregunta, explora los archivos de tu proyecto o empieza con una sugerencia.',
    quickStartLabel: 'Algunas formas de empezar',
    plan: { title: 'Planificar un proyecto', description: 'Convierte una idea en hitos y próximos pasos.', prompt: 'Ayúdame a convertir esta idea en un plan de proyecto claro, con hitos, prioridades y próximos pasos.' },
    explore: { title: 'Explorar mi espacio de trabajo', description: 'Encuentra los archivos importantes y entiende cómo se relacionan.', prompt: 'Ayúdame a entender este espacio de trabajo. Identifica las carpetas y archivos clave y sugiere por dónde empezar.' },
    code: { title: 'Revisar código', description: 'Detecta errores, casos límite y pruebas que faltan.', prompt: 'Revisa el código relevante para encontrar errores, casos límite y pruebas que faltan. Explica primero los hallazgos más importantes.' },
  },
  fr: {
    kicker: 'VOTRE ESPACE DE TRAVAIL LOCAL',
    title: 'Sur quoi travaillons-nous, {name} ?',
    description: 'Posez une question, explorez les fichiers du projet ou partez d’une suggestion.',
    quickStartLabel: 'Quelques idées pour commencer',
    plan: { title: 'Planifier un projet', description: 'Transformez une idée en étapes et priorités.', prompt: 'Aidez-moi à transformer cette idée en un plan de projet clair avec des étapes, des priorités et les prochaines actions.' },
    explore: { title: 'Explorer mon espace de travail', description: 'Repérez les fichiers importants et comprenez leurs liens.', prompt: 'Aidez-moi à comprendre cet espace de travail. Identifiez les dossiers et fichiers importants, puis suggérez par où commencer.' },
    code: { title: 'Relire du code', description: 'Repérez les bugs, cas limites et tests manquants.', prompt: 'Relisez le code concerné pour trouver les bugs, cas limites et tests manquants. Présentez d’abord les constats les plus importants.' },
  },
  ja: {
    kicker: 'ローカルワークスペース',
    title: '{name} さん、何から始めましょう？',
    description: '質問したり、プロジェクトのファイルを調べたり、候補から始めたりできます。',
    quickStartLabel: '最初の一歩',
    plan: { title: 'プロジェクトを計画', description: 'アイデアをマイルストーンと次の手順に整理します。', prompt: 'このアイデアを、マイルストーン、優先順位、次のステップを含む明確なプロジェクト計画にしてください。' },
    explore: { title: 'ワークスペースを調べる', description: '重要なファイルを見つけ、全体のつながりを把握します。', prompt: 'このワークスペースについて説明してください。重要なフォルダーとファイルを特定し、どこから始めるべきか提案してください。' },
    code: { title: 'コードをレビュー', description: 'バグ、境界ケース、不足しているテストを確認します。', prompt: '関連するコードをレビューして、バグ、境界ケース、不足しているテストを見つけてください。重要な指摘から説明してください。' },
  },
  vi: {
    kicker: 'KHÔNG GIAN LÀM VIỆC CỤC BỘ',
    title: 'Chúng ta sẽ cùng làm gì, {name}?',
    description: 'Đặt câu hỏi, khám phá tệp dự án hoặc bắt đầu bằng một gợi ý bên dưới.',
    quickStartLabel: 'Bạn có thể bắt đầu từ đây',
    plan: { title: 'Lập kế hoạch dự án', description: 'Biến ý tưởng thành các mốc và bước tiếp theo.', prompt: 'Giúp tôi biến ý tưởng này thành kế hoạch dự án rõ ràng, gồm các mốc, mức ưu tiên và bước tiếp theo.' },
    explore: { title: 'Khám phá workspace', description: 'Tìm tệp quan trọng và hiểu cách chúng liên kết với nhau.', prompt: 'Giúp tôi hiểu workspace này. Xác định các thư mục và tệp quan trọng, rồi đề xuất nên bắt đầu từ đâu.' },
    code: { title: 'Rà soát mã nguồn', description: 'Tìm lỗi, trường hợp biên và các bài test còn thiếu.', prompt: 'Rà soát phần mã nguồn liên quan để tìm lỗi, trường hợp biên và bài test còn thiếu. Hãy giải thích các phát hiện quan trọng nhất trước.' },
  },
  zh: {
    kicker: '你的本地工作空间',
    title: '{name}，我们接下来做什么？',
    description: '提出问题、探索项目文件，或从下面的建议开始。',
    quickStartLabel: '从这里开始',
    plan: { title: '规划项目', description: '将想法拆解为里程碑和后续步骤。', prompt: '请帮我把这个想法整理成清晰的项目计划，包括里程碑、优先级和下一步行动。' },
    explore: { title: '探索工作空间', description: '找到重要文件并了解它们之间的关系。', prompt: '请帮我了解这个工作空间。找出关键文件夹和文件，并建议我从哪里开始。' },
    code: { title: '审查代码', description: '查找缺陷、边界情况和缺失的测试。', prompt: '请审查相关代码，找出缺陷、边界情况和缺失的测试，并优先解释最重要的发现。' },
  },
};

export function getChatWelcomeCopy(locale: string, botName: string): ChatWelcomeCopy {
  const copy = COPY[locale as keyof typeof COPY] ?? COPY.en;
  return { ...copy, title: copy.title.replace('{name}', () => botName) };
}
