/**
 * DABERHA AI — Centralized Multilingual Copy for the 360° UI Architecture
 * Covers Sidebar, Top Header, Redesigned Home Dashboard, Discover, Agents Hub,
 * Chat History, Favorites, Settings, Trust Bar, and Upgrade CTA across world languages.
 */

export interface RedesignCopyPack {
  sidebar: {
    mainGroup: string;
    accountGroup: string;
    moreGroup: string;
    home: string;
    newChat: string;
    discover: string;
    agents: string;
    projects: string;
    history: string;
    favorites: string;
    subscriptions: string;
    settings: string;
    support: string;
    about: string;
    apiCenter: string;
    certifications: string;
    downloadApp: string;
    guides: string;
    giveaway: string;
    adminPanel: string;
    monitoringCenter: string;
    collapseSidebar: string;
    expandSidebar: string;
    closeDrawer: string;
    upgradeTitle: string;
    upgradeSubtitle: string;
    upgradeCta: string;
    currentPlanLabel: string;
    managePlanCta: string;
  };
  topbar: {
    openMenu: string;
    switchToLight: string;
    switchToDark: string;
    themeStudio: string;
    profileMenu: string;
    guestPlan: string;
    freePlan: string;
    proPlan: string;
    ultraPlan: string;
  };
  home: {
    welcomeGuest: string;
    welcomeUser: string;
    tagline: string;
    composerPlaceholder: string;
    attachFile: string;
    attachedFileLabel: string;
    removeAttachment: string;
    voiceInput: string;
    voiceListening: string;
    voiceUnsupported: string;
    sendPrompt: string;
    suggestions: Array<{ id: string; label: string; prompt: string }>;
    quickToolsTitle: string;
    quickToolsSubtitle: string;
    viewAllTools: string;
    quickTools: Array<{
      id: string;
      slug: string;
      routeType: 'tool' | 'super';
      section?: string;
      tint: 'teal' | 'indigo' | 'blue' | 'emerald' | 'violet';
      title: string;
      subtitle: string;
      promptHint?: string;
    }>;
    modelsTitle: string;
    modelsSubtitle: string;
    modelReady: string;
    modelOnline: string;
    models: Array<{
      id: 'fast' | 'smart' | 'pro' | 'ultra';
      name: string;
      tag: string;
      description: string;
    }>;
    agentsTitle: string;
    agentsSubtitle: string;
    exploreAgents: string;
    launchAgent: string;
    agents: Array<{
      id: string;
      section: string;
      title: string;
      description: string;
      tag: string;
    }>;
    subscriptionTitle: string;
    subscriptionGuestDesc: string;
    usedToday: string;
    remainingToday: string;
    dailyLimit: string;
    unlimited: string;
    upgradeAction: string;
    manageBilling: string;
    startFreeAccount: string;
    trustPillars: Array<{ id: string; title: string; subtitle: string }>;
    brandCalloutSubtitle: string;
  };
  discover: {
    eyebrow: string;
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    allCategories: string;
    openTool: string;
    addToFavorites: string;
    removeFromFavorites: string;
    activeStatus: string;
    maintenanceStatus: string;
    emptyTitle: string;
    emptyDesc: string;
    resetFilters: string;
  };
  agentsPage: {
    eyebrow: string;
    title: string;
    subtitle: string;
    openAgent: string;
    openSuperPlatform: string;
    openProjectMaster: string;
    liveStatus: string;
    readyStatus: string;
    addToFavorites: string;
    removeFromFavorites: string;
    projectMasterTitle: string;
    projectMasterDesc: string;
  };
  historyPage: {
    eyebrow: string;
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    filterAll: string;
    filterPinned: string;
    newChatBtn: string;
    openConversation: string;
    pinAction: string;
    unpinAction: string;
    deleteAction: string;
    guestNotice: string;
    signInToSync: string;
    emptyTitle: string;
    emptyDesc: string;
    messagesCount: string;
    pinnedBadge: string;
  };
  favoritesPage: {
    eyebrow: string;
    title: string;
    subtitle: string;
    toolsSection: string;
    agentsSection: string;
    chatsSection: string;
    emptyTitle: string;
    emptyDesc: string;
    browseTools: string;
    browseAgents: string;
    removeFavorite: string;
  };
  settingsPage: {
    eyebrow: string;
    title: string;
    subtitle: string;
    appearanceTitle: string;
    appearanceDesc: string;
    languageTitle: string;
    languageDesc: string;
    soundTitle: string;
    soundDesc: string;
    accountTitle: string;
    accountGuestDesc: string;
    openThemeStudio: string;
    openLanguageSelector: string;
    signInCta: string;
  };
  chatUi: {
    voiceStart: string;
    voiceStop: string;
    voiceUnavailable: string;
    modePrefix: string;
    goHome: string;
  };
}

const AR_PACK: RedesignCopyPack = {
  sidebar: {
    mainGroup: 'مساحة العمل',
    accountGroup: 'الحساب والدعم',
    moreGroup: 'المنصة والموارد',
    home: 'الرئيسية',
    newChat: 'محادثة جديدة',
    discover: 'اكتشف الأدوات',
    agents: 'وكلاء الذكاء الاصطناعي',
    projects: 'مشاريعي',
    history: 'سجل المحادثات',
    favorites: 'المفضلة',
    subscriptions: 'الاشتراكات',
    settings: 'الإعدادات',
    support: 'مركز الدعم',
    about: 'حول دبرها',
    apiCenter: 'مركز API',
    certifications: 'الشهادات الدولية',
    downloadApp: 'تنزيل التطبيق و TV',
    guides: 'الأدلة والشروحات',
    giveaway: 'المسابقة الكبرى',
    adminPanel: 'لوحة المشرف',
    monitoringCenter: 'مركز المراقبة',
    collapseSidebar: 'طي القائمة الجانبية',
    expandSidebar: 'توسيع القائمة الجانبية',
    closeDrawer: 'إغلاق القائمة',
    upgradeTitle: 'ترقية إلى خطة Ultra',
    upgradeSubtitle: 'قدرات كاملة وأولوية في الاستجابة',
    upgradeCta: 'معرفة المزيد',
    currentPlanLabel: 'خطتك الحالية',
    managePlanCta: 'إدارة الاشتراك',
  },
  topbar: {
    openMenu: 'فتح القائمة الجانبية',
    switchToLight: 'التبديل إلى الوضع الفاتح',
    switchToDark: 'التبديل إلى الوضع الداكن',
    themeStudio: 'إعدادات المظهر والثيمات',
    profileMenu: 'الملف الشخصي ولوحة التحكم',
    guestPlan: 'زائر',
    freePlan: 'مجاني',
    proPlan: 'Pro',
    ultraPlan: 'Ultra',
  },
  home: {
    welcomeGuest: 'مرحباً بك في DABERHA AI',
    welcomeUser: 'أهلاً بعودتك، {name}',
    tagline: 'ذكاء اصطناعي بلا حدود ... في متناول يدك',
    composerPlaceholder: 'ماذا تريد أن تعرف أو تفعل؟',
    attachFile: 'إرفاق ملف أو صورة',
    attachedFileLabel: 'تم إرفاق: {name}',
    removeAttachment: 'إزالة المرفق',
    voiceInput: 'إدخال صوتي',
    voiceListening: 'جارٍ الاستماع لصوتك... اضغط للإيقاف',
    voiceUnsupported: 'المتصفح الحالي لا يدعم الإملاء الصوتي المباشر، يمكنك الكتابة مباشرة.',
    sendPrompt: 'إرسال إلى المحادثة الذكية',
    suggestions: [
      {
        id: 'study',
        label: 'مساعد في الدراسة',
        prompt: 'ساعدني في تنظيم خطة مذاكرة ذكية وتلخيص المفاهيم الأساسية بشكل واضح مع أمثلة عملية.',
      },
      {
        id: 'summarize',
        label: 'تلخيص النصوص',
        prompt: 'أريد تلخيص نص طويل واستخراج أهم النقاط الرئيسية والتوصيات القابلة للتنفيذ.',
      },
      {
        id: 'code',
        label: 'كتابة كود برمجي',
        prompt: 'ساعدني في كتابة كود نظيف وموثق وحل مشكلة برمجية خطوة بخطوة.',
      },
      {
        id: 'ideas',
        label: 'أفكار إبداعية',
        prompt: 'اقترح لي 5 أفكار إبداعية ومبتكرة لمشروع تقني أو محتوى رقمي متميز.',
      },
      {
        id: 'research',
        label: 'البحث والتحليل',
        prompt: 'قم بإعداد بحث منظم وتحليل مقارن حول موضوع سأحدده لك مع المصادر والخطوات.',
      },
    ],
    quickToolsTitle: 'أدوات سريعة',
    quickToolsSubtitle: 'وصول فوري لأكثر أدوات DABERHA AI استخداماً',
    viewAllTools: 'عرض جميع الأدوات',
    quickTools: [
      {
        id: 'smart-search',
        slug: 'chat',
        routeType: 'tool',
        tint: 'teal',
        title: 'البحث الذكي',
        subtitle: 'على الإنترنت وتحليل الإجابات',
      },
      {
        id: 'doc-analysis',
        slug: 'writing',
        routeType: 'tool',
        tint: 'indigo',
        title: 'تلخيص وتحليل المستندات',
        subtitle: 'استخلاص الأفكار وإعادة الصياغة',
      },
      {
        id: 'code-assistant',
        slug: 'code',
        routeType: 'tool',
        tint: 'blue',
        title: 'مساعد البرمجة والكود',
        subtitle: 'بناء وتصحيح ومراجعة الكود',
      },
      {
        id: 'video-studio',
        slug: 'video',
        routeType: 'tool',
        tint: 'emerald',
        title: 'إنشاء فيديو من النص',
        subtitle: 'استوديو الفيديو الذكي',
      },
      {
        id: 'image-studio',
        slug: 'images',
        routeType: 'tool',
        tint: 'violet',
        title: 'مولد الصور بالذكاء الاصطناعي',
        subtitle: 'تصميم صور احترافية فورية',
      },
    ],
    modelsTitle: 'مستويات الذكاء المتاحة',
    modelsSubtitle: 'محركات DABERHA AI المصممة للسرعة والدقة والإنجاز الفوري',
    modelReady: 'جاهز للعمل',
    modelOnline: 'متصل',
    models: [
      {
        id: 'fast',
        name: 'DABERHA Fast',
        tag: 'استجابة فورية',
        description: 'مثالي للأسئلة السريعة، الترجمة اللحظية، والمحادثات اليومية.',
      },
      {
        id: 'smart',
        name: 'DABERHA Smart',
        tag: 'متوازن ذكي',
        description: 'توازن دقيق بين التحليل والكتابة الاحترافية والمهام الدراسية.',
      },
      {
        id: 'pro',
        name: 'DABERHA Pro',
        tag: 'برمجة وتحليل',
        description: 'مخصص للبرمجة المتقدمة، تحليل البيانات، وصياغة المشاريع التقنية.',
      },
      {
        id: 'ultra',
        name: 'DABERHA Ultra',
        tag: 'أقصى قدرة',
        description: 'أعلى مستوى من التفكير العميق، الوكلاء المستقلين، وسير العمل المركّب.',
      },
    ],
    agentsTitle: 'الوكلاء الذكيون',
    agentsSubtitle: 'وكلاء متخصصون ينفذون المهام المعقدة والمشاريع خطوة بخطوة',
    exploreAgents: 'استكشاف جميع الوكلاء',
    launchAgent: 'تشغيل الوكيل',
    agents: [
      {
        id: 'super-agent',
        section: 'super-agent',
        title: 'الوكيل الفائق',
        description: 'تخطيط وتنفيذ المهام متعددة الخطوات وتحليل الملفات بذكاء متكامل.',
        tag: 'تنفيذ شامل',
      },
      {
        id: 'ai-browser',
        section: 'ai-browser',
        title: 'وكيل البحث والويب',
        description: 'جمع المعلومات ومقارنة النتائج وصياغة تقارير بحثية موثقة.',
        tag: 'بحث فوري',
      },
      {
        id: 'coding-sandbox',
        section: 'coding-sandbox',
        title: 'وكيل البرمجة التفاعلي',
        description: 'كتابة واختبار المشاريع البرمجية وتوليد واجهات وأكواد جاهزة.',
        tag: 'تطوير',
      },
      {
        id: 'automation',
        section: 'automation',
        title: 'وكيل الأتمتة وسير العمل',
        description: 'بناء مسارات عمل ذكية ومتكررة توفر وقتك ومجهودك اليومي.',
        tag: 'أتمتة',
      },
    ],
    subscriptionTitle: 'معلومات الاشتراك والاستخدام',
    subscriptionGuestDesc: 'أنت تتصفح بوضع الزائر. سجّل الدخول أو أنشئ حساباً مجانياً لحفظ محادثاتك ومشاريعك ومزامنتها.',
    usedToday: 'المستخدم اليوم',
    remainingToday: 'المتبقي اليوم',
    dailyLimit: 'الحد اليومي',
    unlimited: 'غير محدود',
    upgradeAction: 'ترقية الخطة',
    manageBilling: 'إدارة الاشتراك',
    startFreeAccount: 'إنشاء حساب مجاني',
    trustPillars: [
      { id: 'security', title: 'أمان وخصوصية', subtitle: 'على أعلى مستوى' },
      { id: 'speed', title: 'سرعة فائقة', subtitle: 'في الاستجابة' },
      { id: 'models', title: 'نماذج متقدمة', subtitle: 'بأعلى جودة ذكاء' },
      { id: 'experience', title: 'تجربة استثنائية', subtitle: 'في عالم الذكاء الاصطناعي' },
    ],
    brandCalloutSubtitle: 'أكثر من مجرد ذكاء اصطناعي ... إنه شريكك الذكي.',
  },
  discover: {
    eyebrow: 'دليل المنصة',
    title: 'اكتشف الأدوات الذكية',
    subtitle: 'استعرض جميع أدوات DABERHA AI للكتابة، البرمجة، الصور، الفيديو، الدراسة، وبناء التطبيقات في مكان واحد.',
    searchPlaceholder: 'ابحث عن أداة بالاسم أو الوظيفة...',
    allCategories: 'الكل',
    openTool: 'فتح الأداة',
    addToFavorites: 'إضافة إلى المفضلة',
    removeFromFavorites: 'إزالة من المفضلة',
    activeStatus: 'متاح',
    maintenanceStatus: 'صيانة مؤقتة',
    emptyTitle: 'لم نجد أدوات مطابقة لبحثك',
    emptyDesc: 'جرّب كلمات بحث أخرى أو اعرض جميع الفئات المتاحة.',
    resetFilters: 'إعادة ضبط الفلاتر',
  },
  agentsPage: {
    eyebrow: 'الذكاء الوكيل',
    title: 'وكلاء الذكاء الاصطناعي',
    subtitle: 'اختر وكيلاً متخصصاً لتنفيذ الأبحاث، البرمجة، إدارة المشاريع، أو أتمتة المهام بدقة عالية.',
    openAgent: 'تشغيل الوكيل',
    openSuperPlatform: 'فتح منصة Super AI الكاملة',
    openProjectMaster: 'فتح Project Master',
    liveStatus: 'نشط',
    readyStatus: 'جاهز',
    addToFavorites: 'إضافة الوكيل للمفضلة',
    removeFromFavorites: 'إزالة الوكيل من المفضلة',
    projectMasterTitle: 'وكيل بناء المشاريع الكاملة (Project Master)',
    projectMasterDesc: 'تخطيط هندسي متكامل، هيكل ملفات، كود تنفيذي، وخطط نشر لمشاريعك البرمجية.',
  },
  historyPage: {
    eyebrow: 'الذاكرة والمحادثات',
    title: 'سجل المحادثات',
    subtitle: 'ارجع إلى محادثاتك السابقة، ثبّت المهم منها، أو ابدأ محادثة جديدة بضغطة واحدة.',
    searchPlaceholder: 'ابحث في عناوين المحادثات...',
    filterAll: 'جميع المحادثات',
    filterPinned: 'المثبتة فقط',
    newChatBtn: 'محادثة جديدة',
    openConversation: 'متابعة المحادثة',
    pinAction: 'تثبيت',
    unpinAction: 'إلغاء التثبيت',
    deleteAction: 'حذف',
    guestNotice: 'المحادثات المعروضة محفوظة محلياً على هذا المتصفح. سجّل الدخول لمزامنتها سحابياً عبر جميع أجهزتك.',
    signInToSync: 'تسجيل الدخول للمزامنة',
    emptyTitle: 'لا توجد محادثات بعد',
    emptyDesc: 'ابدأ محادثتك الأولى مع DABERHA AI وسيظهر سجل محادثاتك هنا تلقائياً.',
    messagesCount: '{count} رسالة',
    pinnedBadge: 'مثبتة',
  },
  favoritesPage: {
    eyebrow: 'وصولك السريع',
    title: 'المفضلة',
    subtitle: 'الأدوات، الوكلاء، والمحادثات المثبتة التي تعتمد عليها يومياً في مكان واحد منظم.',
    toolsSection: 'الأدوات المفضلة',
    agentsSection: 'الوكلاء المفضلون',
    chatsSection: 'المحادثات المثبتة',
    emptyTitle: 'قائمة المفضلة فارغة حالياً',
    emptyDesc: 'اضغط على أيقونة النجمة في أي أداة أو وكيل، أو ثبّت محادثة مهمة لتصل إليها فوراً من هنا.',
    browseTools: 'استكشاف الأدوات',
    browseAgents: 'استكشاف الوكلاء',
    removeFavorite: 'إزالة من المفضلة',
  },
  settingsPage: {
    eyebrow: 'التخصيص والتفضيلات',
    title: 'الإعدادات',
    subtitle: 'تحكّم في المظهر، اللغة العالمية، الأصوات، وتفضيلات حسابك داخل DABERHA AI.',
    appearanceTitle: 'المظهر والوضع الليلي',
    appearanceDesc: 'بدّل بين الوضع الداكن الاحترافي، الوضع الفاتح، أو افتح استوديو الثيمات.',
    languageTitle: 'اللغة العالمية والاتجاه',
    languageDesc: 'اختر من بين لغات العالم المدعومة مع دعم كامل لاتجاه RTL و LTR.',
    soundTitle: 'المؤثرات الصوتية الذكية',
    soundDesc: 'تفعيل أو كتم الأصوات التفاعلية الهادئة أثناء الاستخدام.',
    accountTitle: 'الحساب والأمان',
    accountGuestDesc: 'سجّل الدخول لإدارة ملفك الشخصي، اشتراكك، سجل الاستخدام، وإعدادات الأمان.',
    openThemeStudio: 'فتح استوديو الثيمات',
    openLanguageSelector: 'تغيير اللغة',
    signInCta: 'تسجيل الدخول / إنشاء حساب',
  },
  chatUi: {
    voiceStart: 'إدخال صوتي',
    voiceStop: 'إيقاف التسجيل الصوتي',
    voiceUnavailable: 'الإملاء الصوتي غير مدعوم في هذا المتصفح.',
    modePrefix: 'الوضع النشط',
    goHome: 'الرئيسية',
  },
};

const EN_PACK: RedesignCopyPack = {
  sidebar: {
    mainGroup: 'Workspace',
    accountGroup: 'Account & Support',
    moreGroup: 'Platform & Resources',
    home: 'Home',
    newChat: 'New Chat',
    discover: 'Discover Tools',
    agents: 'AI Agents',
    projects: 'My Projects',
    history: 'Chat History',
    favorites: 'Favorites',
    subscriptions: 'Subscriptions',
    settings: 'Settings',
    support: 'Support Center',
    about: 'About DABERHA',
    apiCenter: 'API Center',
    certifications: 'Certifications',
    downloadApp: 'Download App & TV',
    guides: 'Guides',
    giveaway: 'Mega Giveaway',
    adminPanel: 'Admin Panel',
    monitoringCenter: 'Monitoring Center',
    collapseSidebar: 'Collapse sidebar',
    expandSidebar: 'Expand sidebar',
    closeDrawer: 'Close navigation drawer',
    upgradeTitle: 'Upgrade to Ultra',
    upgradeSubtitle: 'Maximum intelligence & priority speed',
    upgradeCta: 'Learn More',
    currentPlanLabel: 'Current Plan',
    managePlanCta: 'Manage Plan',
  },
  topbar: {
    openMenu: 'Open navigation menu',
    switchToLight: 'Switch to light mode',
    switchToDark: 'Switch to dark mode',
    themeStudio: 'Theme & Appearance Studio',
    profileMenu: 'Profile & Dashboard',
    guestPlan: 'Guest',
    freePlan: 'Free',
    proPlan: 'Pro',
    ultraPlan: 'Ultra',
  },
  home: {
    welcomeGuest: 'Welcome to DABERHA AI',
    welcomeUser: 'Welcome back, {name}',
    tagline: 'Limitless AI intelligence ... right at your fingertips',
    composerPlaceholder: 'What would you like to know or build today?',
    attachFile: 'Attach file or image',
    attachedFileLabel: 'Attached: {name}',
    removeAttachment: 'Remove attachment',
    voiceInput: 'Voice input',
    voiceListening: 'Listening... tap to stop',
    voiceUnsupported: 'Direct voice dictation is not supported in this browser. Type your message directly.',
    sendPrompt: 'Send to Smart Chat',
    suggestions: [
      {
        id: 'study',
        label: 'Study Assistant',
        prompt: 'Help me create a focused study plan and summarize key concepts clearly with examples.',
      },
      {
        id: 'summarize',
        label: 'Summarize Text',
        prompt: 'Summarize a long document and extract the key takeaways and actionable steps.',
      },
      {
        id: 'code',
        label: 'Write Clean Code',
        prompt: 'Help me write clean, well-structured code and debug a programming challenge step by step.',
      },
      {
        id: 'ideas',
        label: 'Creative Ideas',
        prompt: 'Suggest 5 original, high-impact ideas for a modern digital product or content campaign.',
      },
      {
        id: 'research',
        label: 'Research & Analysis',
        prompt: 'Prepare a structured research brief and comparative analysis with clear steps.',
      },
    ],
    quickToolsTitle: 'Quick Tools',
    quickToolsSubtitle: 'Instant access to the most-used DABERHA AI workspaces',
    viewAllTools: 'Explore all tools',
    quickTools: [
      {
        id: 'smart-search',
        slug: 'chat',
        routeType: 'tool',
        tint: 'teal',
        title: 'Smart Web Search',
        subtitle: 'Research & instant synthesis',
      },
      {
        id: 'doc-analysis',
        slug: 'writing',
        routeType: 'tool',
        tint: 'indigo',
        title: 'Document Analysis',
        subtitle: 'Summaries & smart rewriting',
      },
      {
        id: 'code-assistant',
        slug: 'code',
        routeType: 'tool',
        tint: 'blue',
        title: 'Code & Dev Assistant',
        subtitle: 'Build, debug & refactor',
      },
      {
        id: 'video-studio',
        slug: 'video',
        routeType: 'tool',
        tint: 'emerald',
        title: 'Text-to-Video Studio',
        subtitle: 'Create AI video scenes',
      },
      {
        id: 'image-studio',
        slug: 'images',
        routeType: 'tool',
        tint: 'violet',
        title: 'AI Image Generator',
        subtitle: 'Studio-grade visual creation',
      },
    ],
    modelsTitle: 'Available Intelligence Modes',
    modelsSubtitle: 'DABERHA AI engines tuned for speed, accuracy, and deep execution',
    modelReady: 'Ready',
    modelOnline: 'Online',
    models: [
      {
        id: 'fast',
        name: 'DABERHA Fast',
        tag: 'Instant',
        description: 'Built for rapid answers, live translation, and smooth daily chat.',
      },
      {
        id: 'smart',
        name: 'DABERHA Smart',
        tag: 'Balanced',
        description: 'Balanced precision for writing, study help, and structured reasoning.',
      },
      {
        id: 'pro',
        name: 'DABERHA Pro',
        tag: 'Engineering',
        description: 'Engineered for software development, technical analysis, and deep synthesis.',
      },
      {
        id: 'ultra',
        name: 'DABERHA Ultra',
        tag: 'Maximum Power',
        description: 'Flagship deep reasoning, autonomous agents, and complex workflows.',
      },
    ],
    agentsTitle: 'Smart Agents',
    agentsSubtitle: 'Specialized AI agents that plan and execute multi-step tasks',
    exploreAgents: 'Explore all agents',
    launchAgent: 'Launch Agent',
    agents: [
      {
        id: 'super-agent',
        section: 'super-agent',
        title: 'Super Agent',
        description: 'Plan and execute multi-step workflows and document analysis end to end.',
        tag: 'Autonomous',
      },
      {
        id: 'ai-browser',
        section: 'ai-browser',
        title: 'Web Research Agent',
        description: 'Gather sources, compare findings, and deliver structured briefs.',
        tag: 'Live Research',
      },
      {
        id: 'coding-sandbox',
        section: 'coding-sandbox',
        title: 'Coding Sandbox Agent',
        description: 'Generate, inspect, and iterate on production-ready code interactively.',
        tag: 'Engineering',
      },
      {
        id: 'automation',
        section: 'automation',
        title: 'Workflow Automator',
        description: 'Design repeatable smart automations that save hours every week.',
        tag: 'Automation',
      },
    ],
    subscriptionTitle: 'Subscription & Usage',
    subscriptionGuestDesc: 'You are browsing as a guest. Sign in or create a free account to sync chats, projects, and favorites.',
    usedToday: 'Used Today',
    remainingToday: 'Remaining',
    dailyLimit: 'Daily Limit',
    unlimited: 'Unlimited',
    upgradeAction: 'Upgrade Plan',
    manageBilling: 'Manage Subscription',
    startFreeAccount: 'Create Free Account',
    trustPillars: [
      { id: 'security', title: 'Security & Privacy', subtitle: 'Enterprise-grade protection' },
      { id: 'speed', title: 'Ultra-Fast Speed', subtitle: 'Instant response delivery' },
      { id: 'models', title: 'Advanced Models', subtitle: 'Multi-tier AI intelligence' },
      { id: 'experience', title: 'Refined Experience', subtitle: 'Built for daily mastery' },
    ],
    brandCalloutSubtitle: 'More than artificial intelligence ... your smart daily partner.',
  },
  discover: {
    eyebrow: 'Platform Directory',
    title: 'Discover AI Tools',
    subtitle: 'Explore all DABERHA AI tools for writing, coding, image & video creation, studying, and app building.',
    searchPlaceholder: 'Search tools by name or capability...',
    allCategories: 'All',
    openTool: 'Open Tool',
    addToFavorites: 'Add to favorites',
    removeFromFavorites: 'Remove from favorites',
    activeStatus: 'Available',
    maintenanceStatus: 'Maintenance',
    emptyTitle: 'No matching tools found',
    emptyDesc: 'Try a different keyword or reset the category filter.',
    resetFilters: 'Reset Filters',
  },
  agentsPage: {
    eyebrow: 'Agentic Intelligence',
    title: 'AI Agents',
    subtitle: 'Launch specialized agents for research, software engineering, project architecture, and workflow automation.',
    openAgent: 'Launch Agent',
    openSuperPlatform: 'Open Full Super AI Platform',
    openProjectMaster: 'Open Project Master',
    liveStatus: 'Live',
    readyStatus: 'Ready',
    addToFavorites: 'Favorite agent',
    removeFromFavorites: 'Remove favorite agent',
    projectMasterTitle: 'Project Master Autonomous Architect',
    projectMasterDesc: 'End-to-end software architecture, file trees, runnable code, and deployment checklists.',
  },
  historyPage: {
    eyebrow: 'Conversation Memory',
    title: 'Chat History',
    subtitle: 'Resume past conversations, pin key threads, or start a fresh chat anytime.',
    searchPlaceholder: 'Search conversation titles...',
    filterAll: 'All Chats',
    filterPinned: 'Pinned Only',
    newChatBtn: 'New Chat',
    openConversation: 'Resume Chat',
    pinAction: 'Pin',
    unpinAction: 'Unpin',
    deleteAction: 'Delete',
    guestNotice: 'These chats are stored locally in this browser. Sign in to sync them securely across devices.',
    signInToSync: 'Sign in to Sync',
    emptyTitle: 'No conversations yet',
    emptyDesc: 'Start your first chat with DABERHA AI and your history will appear here automatically.',
    messagesCount: '{count} messages',
    pinnedBadge: 'Pinned',
  },
  favoritesPage: {
    eyebrow: 'Quick Access',
    title: 'Favorites',
    subtitle: 'Your starred tools, preferred AI agents, and pinned conversations in one unified view.',
    toolsSection: 'Favorite Tools',
    agentsSection: 'Favorite Agents',
    chatsSection: 'Pinned Conversations',
    emptyTitle: 'Your favorites list is empty',
    emptyDesc: 'Star any tool or AI agent, or pin an important chat to access it instantly here.',
    browseTools: 'Discover Tools',
    browseAgents: 'Explore Agents',
    removeFavorite: 'Remove from favorites',
  },
  settingsPage: {
    eyebrow: 'Preferences',
    title: 'Settings',
    subtitle: 'Customize appearance, global language, audio feedback, and account preferences.',
    appearanceTitle: 'Appearance & Theme Mode',
    appearanceDesc: 'Switch between Dark Premium UI, Light Mode, or open the Theme Studio.',
    languageTitle: 'Global Language & Direction',
    languageDesc: 'Choose from supported world languages with full RTL & LTR layout adaptation.',
    soundTitle: 'Interactive Audio Feedback',
    soundDesc: 'Enable or mute subtle interaction sounds across the workspace.',
    accountTitle: 'Account & Security',
    accountGuestDesc: 'Sign in to manage your profile, subscription, usage history, and security settings.',
    openThemeStudio: 'Open Theme Studio',
    openLanguageSelector: 'Change Language',
    signInCta: 'Sign In / Create Account',
  },
  chatUi: {
    voiceStart: 'Voice input',
    voiceStop: 'Stop voice input',
    voiceUnavailable: 'Voice dictation is not supported in this browser.',
    modePrefix: 'Active Mode',
    goHome: 'Home',
  },
};

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

function mergePack(base: RedesignCopyPack, override: DeepPartial<RedesignCopyPack>): RedesignCopyPack {
  return {
    sidebar: { ...base.sidebar, ...(override.sidebar || {}) },
    topbar: { ...base.topbar, ...(override.topbar || {}) },
    home: {
      ...base.home,
      ...(override.home || {}),
      suggestions: (override.home?.suggestions as RedesignCopyPack['home']['suggestions']) || base.home.suggestions,
      quickTools: (override.home?.quickTools as RedesignCopyPack['home']['quickTools']) || base.home.quickTools,
      models: (override.home?.models as RedesignCopyPack['home']['models']) || base.home.models,
      agents: (override.home?.agents as RedesignCopyPack['home']['agents']) || base.home.agents,
      trustPillars: (override.home?.trustPillars as RedesignCopyPack['home']['trustPillars']) || base.home.trustPillars,
    },
    discover: { ...base.discover, ...(override.discover || {}) },
    agentsPage: { ...base.agentsPage, ...(override.agentsPage || {}) },
    historyPage: { ...base.historyPage, ...(override.historyPage || {}) },
    favoritesPage: { ...base.favoritesPage, ...(override.favoritesPage || {}) },
    settingsPage: { ...base.settingsPage, ...(override.settingsPage || {}) },
    chatUi: { ...base.chatUi, ...(override.chatUi || {}) },
  };
}

const LOCALE_OVERRIDES: Record<string, DeepPartial<RedesignCopyPack>> = {
  fr: {
    sidebar: {
      mainGroup: 'Espace de travail',
      accountGroup: 'Compte & Support',
      moreGroup: 'Plateforme',
      home: 'Accueil',
      newChat: 'Nouveau chat',
      discover: 'Découvrir les outils',
      agents: 'Agents IA',
      projects: 'Mes projets',
      history: 'Historique',
      favorites: 'Favoris',
      subscriptions: 'Abonnements',
      settings: 'Paramètres',
      support: 'Centre de support',
      about: 'À propos',
      upgradeTitle: 'Passer au plan Ultra',
      upgradeCta: 'En savoir plus',
    },
    home: {
      welcomeGuest: 'Bienvenue sur DABERHA AI',
      welcomeUser: 'Bon retour, {name}',
      tagline: "L'intelligence artificielle sans limites ... à portée de main",
      composerPlaceholder: 'Que souhaitez-vous savoir ou créer ?',
      quickToolsTitle: 'Outils rapides',
      modelsTitle: 'Modes intelligents disponibles',
      agentsTitle: 'Agents intelligents',
      subscriptionTitle: 'Abonnement et utilisation',
      brandCalloutSubtitle: "Plus qu'une IA ... votre partenaire intelligent.",
    },
  },
  es: {
    sidebar: {
      mainGroup: 'Espacio de trabajo',
      accountGroup: 'Cuenta y Soporte',
      moreGroup: 'Plataforma',
      home: 'Inicio',
      newChat: 'Nuevo chat',
      discover: 'Descubrir herramientas',
      agents: 'Agentes IA',
      projects: 'Mis proyectos',
      history: 'Historial',
      favorites: 'Favoritos',
      subscriptions: 'Suscripciones',
      settings: 'Configuración',
      support: 'Soporte',
      about: 'Acerca de DABERHA',
      upgradeTitle: 'Actualizar a Ultra',
      upgradeCta: 'Saber más',
    },
    home: {
      welcomeGuest: 'Bienvenido a DABERHA AI',
      welcomeUser: 'Hola de nuevo, {name}',
      tagline: 'Inteligencia artificial sin límites ... a tu alcance',
      composerPlaceholder: '¿Qué quieres saber o crear hoy?',
      quickToolsTitle: 'Herramientas rápidas',
      modelsTitle: 'Modos inteligentes disponibles',
      agentsTitle: 'Agentes inteligentes',
      subscriptionTitle: 'Suscripción y uso',
      brandCalloutSubtitle: 'Más que inteligencia artificial ... tu aliado inteligente.',
    },
  },
  de: {
    sidebar: {
      home: 'Startseite',
      newChat: 'Neuer Chat',
      discover: 'Tools entdecken',
      agents: 'KI-Agenten',
      projects: 'Meine Projekte',
      history: 'Chat-Verlauf',
      favorites: 'Favoriten',
      subscriptions: 'Abonnements',
      settings: 'Einstellungen',
      support: 'Support-Center',
      about: 'Über DABERHA',
      upgradeTitle: 'Auf Ultra upgraden',
      upgradeCta: 'Mehr erfahren',
    },
    home: {
      welcomeGuest: 'Willkommen bei DABERHA AI',
      welcomeUser: 'Willkommen zurück, {name}',
      tagline: 'Grenzenlose KI ... direkt in deiner Hand',
      composerPlaceholder: 'Was möchtest du heute wissen oder erstellen?',
      quickToolsTitle: 'Schnell-Tools',
      modelsTitle: 'Verfügbare KI-Modi',
      agentsTitle: 'Smarte Agenten',
    },
  },
  tr: {
    sidebar: {
      home: 'Ana Sayfa',
      newChat: 'Yeni Sohbet',
      discover: 'Araçları Keşfet',
      agents: 'Yapay Zeka Ajanları',
      projects: 'Projelerim',
      history: 'Sohbet Geçmişi',
      favorites: 'Favoriler',
      subscriptions: 'Abonelikler',
      settings: 'Ayarlar',
      support: 'Destek Merkezi',
      about: 'DABERHA Hakkında',
      upgradeTitle: 'Ultra Planına Yükselt',
      upgradeCta: 'Daha Fazla',
    },
    home: {
      welcomeGuest: "DABERHA AI'ye Hoş Geldiniz",
      welcomeUser: 'Tekrar hoş geldin, {name}',
      tagline: 'Sınırsız yapay zeka ... parmaklarınızın ucunda',
      composerPlaceholder: 'Bugün ne öğrenmek veya yapmak istiyorsunuz?',
      quickToolsTitle: 'Hızlı Araçlar',
      modelsTitle: 'Kullanılabilir Akıllı Modlar',
      agentsTitle: 'Akıllı Ajanlar',
    },
  },
  fa: {
    sidebar: {
      home: 'صفحه اصلی',
      newChat: 'گفتگوی جدید',
      discover: 'کشف ابزارها',
      agents: 'عامل‌های هوش مصنوعی',
      projects: 'پروژه‌های من',
      history: 'تاریخچه گفتگوها',
      favorites: 'علاقه‌مندی‌ها',
      subscriptions: 'اشتراک‌ها',
      settings: 'تنظیمات',
      support: 'مرکز پشتیبانی',
      about: 'درباره دبرها',
      upgradeTitle: 'ارتقا به طرح Ultra',
      upgradeCta: 'اطلاعات بیشتر',
    },
    home: {
      welcomeGuest: 'به DABERHA AI خوش آمدید',
      welcomeUser: 'خوش برگشتی، {name}',
      tagline: 'هوش مصنوعی بی‌مرز ... در دستان شما',
      composerPlaceholder: 'امروز چه چیزی می‌خواهید بدانید یا بسازید؟',
      quickToolsTitle: 'ابزارهای سریع',
      modelsTitle: 'حالت‌های هوشمند در دسترس',
      agentsTitle: 'عامل‌های هوشمند',
    },
  },
  ur: {
    sidebar: {
      home: 'ہوم',
      newChat: 'نئی چیٹ',
      discover: 'ٹولز دریافت کریں',
      agents: 'اے آئی ایجنٹس',
      projects: 'میرے پروجیکٹس',
      history: 'چیٹ ہسٹری',
      favorites: 'پسندیدہ',
      subscriptions: 'سبسکرپشنز',
      settings: 'ترتیبات',
      support: 'سپورٹ سینٹر',
      about: 'دبرہا کے بارے میں',
      upgradeTitle: 'Ultra پلان پر اپ گریڈ کریں',
      upgradeCta: 'مزید جانیں',
    },
    home: {
      welcomeGuest: 'DABERHA AI میں خوش آمدید',
      welcomeUser: 'دوبارہ خوش آمدید، {name}',
      tagline: 'لامحدود مصنوعی ذہانت ... آپ کی دسترس میں',
      composerPlaceholder: 'آج آپ کیا جاننا یا بنانا چاہتے ہیں؟',
      quickToolsTitle: 'فوری ٹولز',
      modelsTitle: 'دستیاب ذہین ماڈلز',
      agentsTitle: 'سمارٹ ایجنٹس',
    },
  },
  ru: {
    sidebar: {
      home: 'Главная',
      newChat: 'Новый чат',
      discover: 'Инструменты',
      agents: 'ИИ-агенты',
      projects: 'Мои проекты',
      history: 'История чатов',
      favorites: 'Избранное',
      subscriptions: 'Подписки',
      settings: 'Настройки',
      support: 'Поддержка',
      about: 'О DABERHA',
    },
    home: {
      welcomeGuest: 'Добро пожаловать в DABERHA AI',
      welcomeUser: 'С возвращением, {name}',
      composerPlaceholder: 'Что вы хотите узнать или создать?',
      quickToolsTitle: 'Быстрые инструменты',
    },
  },
  'zh-Hans': {
    sidebar: {
      home: '首页',
      newChat: '新对话',
      discover: '探索工具',
      agents: 'AI 智能体',
      projects: '我的项目',
      history: '对话历史',
      favorites: '收藏夹',
      subscriptions: '订阅方案',
      settings: '设置',
      support: '支持中心',
      about: '关于 DABERHA',
    },
    home: {
      welcomeGuest: '欢迎使用 DABERHA AI',
      welcomeUser: '欢迎回来，{name}',
      composerPlaceholder: '今天想了解或创作什么？',
      quickToolsTitle: '快捷工具',
    },
  },
  ja: {
    sidebar: {
      home: 'ホーム',
      newChat: '新しいチャット',
      discover: 'ツールを探す',
      agents: 'AIエージェント',
      projects: 'プロジェクト',
      history: 'チャット履歴',
      favorites: 'お気に入り',
      subscriptions: 'サブスクリプション',
      settings: '設定',
      support: 'サポート',
      about: 'DABERHAについて',
    },
    home: {
      welcomeGuest: 'DABERHA AIへようこそ',
      welcomeUser: 'おかえりなさい、{name}',
      composerPlaceholder: '何を知りたいですか？何を作りますか？',
      quickToolsTitle: 'クイックツール',
    },
  },
  ko: {
    sidebar: {
      home: '홈',
      newChat: '새 채팅',
      discover: '도구 탐색',
      agents: 'AI 에이전트',
      projects: '내 프로젝트',
      history: '대화 기록',
      favorites: '즐겨찾기',
      subscriptions: '구독',
      settings: '설정',
      support: '지원 센터',
      about: 'DABERHA 소개',
    },
    home: {
      welcomeGuest: 'DABERHA AI에 오신 것을 환영합니다',
      welcomeUser: '다시 오신 것을 환영합니다, {name}',
      composerPlaceholder: '무엇을 알고 싶거나 만들고 싶으신가요?',
      quickToolsTitle: '빠른 도구',
    },
  },
  ckb: {
    sidebar: {
      home: 'سەرەکی',
      newChat: 'گفتوگۆی نوێ',
      discover: 'ئامرازەکان',
      agents: 'بریکارەکانی زیرەکی',
      projects: 'پڕۆژەکانم',
      history: 'تۆماری گفتوگۆکان',
      favorites: 'دڵخوازەکان',
      subscriptions: 'بەشداریکردن',
      settings: 'ڕێکخستنەکان',
      support: 'ناوەندی پشتگیری',
      about: 'دەربارەی دبرها',
    },
    home: {
      welcomeGuest: 'بەخێربێیت بۆ DABERHA AI',
      welcomeUser: 'بەخێربێیتەوە، {name}',
      composerPlaceholder: 'دەتەوێت ئەمڕۆ چی بزانیت یان دروستی بکەیت؟',
      quickToolsTitle: 'ئامرازە خێراکان',
    },
  },
};

export function getRedesignCopy(localeCode: string): RedesignCopyPack {
  const normalized = String(localeCode || 'ar').trim();
  if (normalized === 'ar' || normalized.startsWith('ar-')) {
    return AR_PACK;
  }
  if (normalized === 'en' || normalized.startsWith('en-')) {
    return EN_PACK;
  }
  const exactOverride = LOCALE_OVERRIDES[normalized];
  if (exactOverride) {
    return mergePack(EN_PACK, exactOverride);
  }
  const baseLang = normalized.split('-')[0];
  if (baseLang === 'ar') return AR_PACK;
  if (LOCALE_OVERRIDES[baseLang]) {
    return mergePack(EN_PACK, LOCALE_OVERRIDES[baseLang]);
  }
  return EN_PACK;
}

export function interpolateCopy(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    key in vars ? String(vars[key]) : ''
  );
}
