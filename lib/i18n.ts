// Texte der Oberfläche. Englisch ist die Hauptsprache, Deutsch bleibt als Übersetzung erhalten.
// Sprache kommt aus dem Cookie "lang" (Umschalter folgt), Standard: en.
import type { RangeKey } from './range.ts';

export type Lang = 'en' | 'de';
export const LANGS: Lang[] = ['en', 'de'];
export const LOCALE: Record<Lang, string> = { en: 'en-US', de: 'de-DE' };
export const parseLang = (v: string | undefined | null): Lang => (v === 'de' ? 'de' : 'en');

const en = {
  lang: 'en' as Lang,
  locale: 'en-US',
  common: {
    allCreators: 'All creators',
    refresh: 'Refresh now',
    refreshing: 'Loading from OnlyMonsters…',
    refreshed: 'Updated',
    refreshedBackground: 'Updated. Welcome checks continue in the background.',
    refreshErrors: (n: number) => `Updated with ${n} error${n === 1 ? '' : 's'} (see sync log)`,
    refreshFailed: 'Refresh failed',
    error: (s: number) => `Error ${s}`,
    timesIn: (tz: string) => `Times in ${tz}.`,
    lastSync: 'Last sync:',
    noData: 'No data yet. Click “Refresh now” to run the first sync with OnlyMonsters.',
    signOut: 'Sign out',
    loading: 'Loading…',
    of: 'of',
    total: 'Total',
    showDetails: 'Show details',
    ofPrev: 'of previous step', ofFirst: 'of all',
    oclock: (h: number) => `${h}:00`,
    agoMin: (n: number) => `${n} min ago`,
    agoHours: (n: number) => `${n} h ago`,
    agoDays: (n: number) => `${n} days ago`,
  },
  nav: {
    main: 'Main navigation', backend: 'Backend', traffic: 'Traffic', overview: 'Overview', subs: 'New Subs',
    welcome: 'Welcome Messages', chatter: 'Chatters', social: 'Social Media', tracker: 'Social Tracker ↗',
    phoneFarm: 'Phone Farm', soon: 'soon', phoneFarmHint: 'Phone Farm link coming soon',
  },
  range: {
    labels: {
      today: 'Today', yesterday: 'Yesterday', '7d': '7 days', '30d': '30 days', this_week: 'This week', last_week: 'Last week',
      this_month: 'This month', last_month: 'Last month', all: 'All time', custom: 'Custom',
    } as Record<RangeKey, string>,
    more: 'More', from: 'From', to: 'To', apply: 'Apply', customRange: 'Custom range', berlin: 'Berlin time, days start at 0:00',
  },
  dash: {
    morning: 'Good morning', day: 'Good afternoon', evening: 'Good evening',
    totalRevenue: 'Total revenue', newSubs: 'New subs', returning: (n: number) => `incl. ${n} returning`,
    sales: 'Purchases (PPV)', avg: 'avg', subs: 'Subscriptions', messages: 'Messages', tips: 'Tips', other: 'Other', revenue: 'Revenue',
    revenueSplit: 'Revenue split', compare: 'By creator', welcomeLink: 'Welcome messages →',
    cols: { creator: 'Creator', newSubs: 'New subs', paid: 'Paid', free: 'Free', trial: 'Trial', returning: 'Returning', welcomeReplied: 'Welcome replied', revenue: 'Revenue', subs: 'Subs', sales: 'Purchases', avgSale: 'Avg purchase', tips: 'Tips' },
    subsLink: 'Subs',
    paidHint: 'Fan paid (incl. discount promo)', trialHint: 'Free via promo / free trial link', freeHint: 'Free without promo (free account)',
    footnote: (replied: number, checked: number) => `New subs = first subscriptions and returning fans, without renewals (like CreatorHero). Paid = fan paid, incl. discount promos. Trial = free via promo or free trial link. Free = free without promo. Welcome replied: ${replied} of ${checked} checked first-time subs.`,
  },
  subs: {
    title: 'New Subs',
    intro: 'Who subscribed, which type, and how many of them answered the welcome message.',
    funnelTitle: 'From subscribe to reply',
    stepNew: 'New subs', stepFirst: 'First-time subs', stepChecked: 'Welcome checked', stepReplied: 'Replied',
    stepNewHint: 'All new subscriptions, without renewals', stepFirstHint: 'Without returning fans, they get no welcome message',
    stepCheckedHint: 'Chat read by the tool', stepRepliedHint: 'Fan wrote after subscribing',
    breakdownTitle: 'New subs breakdown', ofNew: 'of new subs',
    breakdownHint: 'Every new sub is either first-time or returning. Per group: who replied to our first message (welcome message or chatter) since subscribing, and who did not. Percent of checked chats.',
    groups: { first: 'First-time subs', returning: 'Returning subs' } as Record<'first' | 'returning', string>,
    groupHints: { first: 'never subscribed before', returning: 'subscribed again' } as Record<'first' | 'returning', string>,
    groupShort: { first: 'First-time', returning: 'Returning' } as Record<'first' | 'returning', string>,
    groupFilters: { all: 'All new subs', first: 'First-time', returning: 'Returning' } as Record<'all' | 'first' | 'returning', string>,
    statusLabels: { replied: 'Replied', seen: 'Seen, no reply', unseen: 'Not seen', no_message: 'No message from us', pending: 'Not checked yet' } as Record<'replied' | 'seen' | 'unseen' | 'no_message' | 'pending', string>,
    notRepliedLabel: 'Not replied',
    byType: 'By type', replied: 'replied', ofChecked: 'of checked', notChecked: 'not checked yet',
    chartTitle: 'New subs over time', repliedLine: 'Replied',
    perCreator: 'By creator',
    cols: { creator: 'Creator', subs: 'New subs', paid: 'Paid', free: 'Free', trial: 'Trial', first: 'First-time', firstReplied: 'First-time replied', returning: 'Returning', returningReplied: 'Returning replied' },
    fanList: 'Fan list', fanListHint: 'Open fans first. Click a filter to narrow it down.',
    filters: { open: 'Open', unseen: 'Not seen', seen: 'Seen, ignored', replied: 'Replied', all: 'All' },
    fanCols: { fan: 'Fan', creator: 'Creator', subscribed: 'Subscribed', group: 'New / returning', sub: 'Subscription', welcome: 'Welcome message', lastChatter: 'Last chatter' },
    free: 'Free/Trial', pending: 'Not checked yet', replyAt: 'Reply', checked: 'checked', openChat: 'Open chat', noLink: 'no link', noRows: 'No subs for this filter.',
    footnote: 'The fan list shows every new sub of the range, first-time and returning, so the filters add up to the numbers above. Returning fans usually get no auto welcome message; for them the tool checks whether they saw or answered any message from us since they subscribed again. “Seen” means OnlyFans shows two ticks on at least one of our messages since the sub. New subs are re-checked for 48 hours, later replies come via webhook. “Open chat” opens the fan chat on OnlyFans; in the OnlyMonsters browser app it lands in the creator session.',
    fanFallback: (id: string) => `Fan ${id}`,
  },
  welcome: {
    title: 'Welcome Messages',
    intro: 'How many first-time subs see and answer the welcome message.',
    funnelTitle: 'Welcome message funnel',
    stepSubs: 'First-time subs', stepSent: 'Welcome sent', stepSeen: 'Seen', stepReplied: 'Replied',
    stepSubsHint: 'Checked first-time subs in the range', stepSentHint: 'A message from us after the sub', stepSeenHint: 'Two ticks or reply', stepRepliedHint: 'Fan wrote back',
    omRate: 'Reply rate per OnlyMonsters', omRateHint: 'active welcome messages, since start',
    chartTitle: 'Reply rate', ownLine: 'Own check: replied ÷ checked subs', omLine: 'OnlyMonsters: new replies ÷ new welcome messages (daily diff)',
    perCreator: 'By creator',
    cols: { creator: 'Creator', subs: 'First-time subs', checked: 'Checked', sent: 'Welcome sent', seen: 'Seen, ignored', unseen: 'Not seen', noMessage: 'No message', replied: 'Replied', rate: 'Reply rate', omRate: 'OM reply rate' },
    daily: 'Daily breakdown', day: 'Day', omSent: 'OM sent', omReplied: 'OM replies', omRateCol: 'OM rate',
    campaigns: 'Active welcome messages per OnlyMonsters (since start)', noSnapshot: 'No snapshot yet. Click “Refresh now”.',
    campCols: { creator: 'Creator', status: 'Status', since: 'Since', targeted: 'Recipients', sent: 'Sent', replied: 'Replies', rate: 'Reply rate', asOf: 'As of' },
    footnote: 'Own check: the tool reads the chat of every first-time sub. “Replied” = fan wrote after subscribing, “Seen, ignored” = two ticks, no reply, “Not seen” = one tick. Returning fans are not included. OM columns are the difference of the OnlyMonsters totals between two days and appear from the second synced day, before that “—”.',
    campaignNote: 'Numbers for the first welcome message, as in OnlyMonsters under Auto Messages. OnlyMonsters may show a lower rate there because it also counts follow-up messages.',
    fansLink: 'Single fans: New Subs',
  },
  chatter: {
    title: 'Chatters',
    intro: 'Metrics per chatter from OnlyMonsters, defined like OnlyMonsters Team Metrics.',
    noData: 'No chatter data yet. Click “Refresh now”; the first sync fetches the last 30 days.',
    revenue: 'Chatter revenue', revenueHint: 'PPV, posts, tips', perHour: 'Revenue per hour', perHourHint: (h: number) => `revenue ÷ ${h} h per shift`,
    ppv: 'PPV sent → sold', responseTime: 'Avg response time', responseHint: 'replies within 60 min',
    messages: 'Messages sent', activeChatters: 'Active chatters',
    perDay: 'Revenue per day', perChatter: 'Per chatter',
    cols: { chatter: 'Chatter', revenue: 'Revenue', perHour: 'Revenue / hour', shifts: 'Shifts', ppvSent: 'PPV sent', ppvSold: 'PPV sold', buyRate: 'Purchase rate', ppvRevenue: 'PPV revenue', avgPpv: 'Avg sold PPV', tips: 'Tips', messages: 'Messages', chats: 'Chats', response: 'Avg response' },
    footnote: (h: number) => `Source: OnlyMonsters Team Metrics. Revenue = sold PPV messages + sold posts + tips that OnlyMonsters attributes to the chatter. Revenue per hour = revenue ÷ (${h} h × days with activity). Purchase rate = PPV sold ÷ PPV sent (OnlyMonsters “PPV Open Rate”), it rises with fitting prices, good timing and warm chats. Avg response time counts replies within 60 minutes, like OnlyMonsters. Chats = fans the chatter wrote to personally. Chatters without activity in the range are hidden.`,
  },
  traffic: {
    title: 'Social Media',
    intro: (tz: string) => `Data from the Social Tracker, days in ${tz}. Manage accounts and reel details in the`,
    readError: 'Social Tracker data not readable:', noAccess: 'No social accounts visible. The Social Tracker only shows data for emails on its team list; your email has to be listed there.',
    opens: 'Link page views', opensHint: 'visits of the link page', clicks: 'Clicks to OnlyFans', clicksOf: (p: string) => `${p} of views`, clicksSrc: 'from GAML or OnlyMonsters',
    subs: 'New subs via links', subsHint: (r: number, p: string) => `${r} returning · ${p} of clicks`, spent: 'Revenue of these fans', spentHint: 'spent so far, per OnlyMonsters',
    opensClicks: 'Views and clicks', views: 'Views', clicksShort: 'Clicks', subsChart: 'New subs via tracking links', newSubs: 'New subs',
    perAccount: 'Per account',
    cols: { account: 'Account', creator: 'Creator', followers: 'Followers', change: 'Change', opens: 'Views', clicks: 'Clicks', newSubs: 'New subs', returning: 'Returning', conv: 'Click → sub', spent: 'Fan revenue', link: 'OM tracking link' },
    asOf: 'as of', totalLink: (c: string, s: string) => `total ${c} clicks · ${s} subs`, inactive: ' · inactive', notLinked: 'not linked',
    footnote: 'Views and clicks: GAML first; without GAML the Safari redirect (views) and OnlyMonsters (clicks) count, nothing is added twice. Subs: subscriptions via the account’s OnlyMonsters tracking link, “New subs” = first subscription, “Returning” = re-subscription. Instagram followers only from RocketAPI. Accounts without a linked tracking link show “—” for subs.',
    sources: 'Social Tracker data sources', srcCols: { source: 'Source', last: 'Last run', status: 'Status', lastOk: 'Last success', note: 'Note' },
    ok: 'ok', partial: 'partial', failed: 'error', latestFollowers: (d: string) => `Latest follower count from ${d}`,
  },
  status: { replied: 'Replied', seen: 'Seen, no reply', unseen: 'Not seen', no_message: 'No welcome message' },
  notes: { show: 'Notes', hide: 'Hide notes', loading: 'Loading…', none: 'No notes in OnlyMonsters.', pinned: 'pinned' },
  login: {
    welcome: 'Welcome back', linkIntro: 'You get a secure login link by email.', pwIntro: 'Sign in with your password.', method: 'Login method',
    emailLink: 'Email link', password: 'Password', email: 'Email', wait: 'Please wait…', signIn: 'Sign in', sendLink: 'Send login link',
    linkSent: 'Login link sent. Check your inbox.', failed: 'Sign-in failed.',
  },
  denied: { title: 'No access', text: 'This email is not enabled for the team. Please contact Tan.' },
};

export type Dict = typeof en;

const de: Dict = {
  lang: 'de',
  locale: 'de-DE',
  common: {
    allCreators: 'Alle Creator',
    refresh: 'Jetzt aktualisieren',
    refreshing: 'Lädt von OnlyMonsters…',
    refreshed: 'Aktualisiert',
    refreshedBackground: 'Aktualisiert. Welcome-Prüfung läuft im Hintergrund weiter.',
    refreshErrors: (n: number) => `Aktualisiert, ${n} Fehler (siehe Sync-Protokoll)`,
    refreshFailed: 'Aktualisierung fehlgeschlagen',
    error: (s: number) => `Fehler ${s}`,
    timesIn: (tz: string) => `Zeiten nach ${tz}.`,
    lastSync: 'Letzter Abgleich:',
    noData: 'Noch keine Daten. Klick auf „Jetzt aktualisieren“, um den ersten Abgleich mit OnlyMonsters zu starten.',
    signOut: 'Abmelden',
    loading: 'Lädt…',
    of: 'von',
    total: 'Gesamt',
    showDetails: 'Details anzeigen',
    ofPrev: 'der Vorstufe', ofFirst: 'von allen',
    oclock: (h: number) => `${h} Uhr`,
    agoMin: (n: number) => `vor ${n} Min.`,
    agoHours: (n: number) => `vor ${n} Std.`,
    agoDays: (n: number) => `vor ${n} Tagen`,
  },
  nav: {
    main: 'Hauptnavigation', backend: 'Backend', traffic: 'Traffic', overview: 'Overview', subs: 'Neue Subs',
    welcome: 'Welcome-Messages', chatter: 'Chatter', social: 'Social Media', tracker: 'Social Tracker ↗',
    phoneFarm: 'Phone Farm', soon: 'bald', phoneFarmHint: 'Kopplung mit der Phone Farm folgt',
  },
  range: {
    labels: {
      today: 'Heute', yesterday: 'Gestern', '7d': '7 Tage', '30d': '30 Tage', this_week: 'Diese Woche', last_week: 'Letzte Woche',
      this_month: 'Dieser Monat', last_month: 'Letzter Monat', all: 'Gesamt', custom: 'Eigener Zeitraum',
    },
    more: 'Mehr', from: 'Von', to: 'Bis', apply: 'Anwenden', customRange: 'Eigener Zeitraum', berlin: 'Berliner Zeit, Tage beginnen um 0 Uhr',
  },
  dash: {
    morning: 'Guten Morgen', day: 'Guten Tag', evening: 'Guten Abend',
    totalRevenue: 'Gesamtumsatz', newSubs: 'Neue Subs', returning: (n: number) => `davon ${n} Rückkehrer`,
    sales: 'Käufe (PPV)', avg: 'Ø', subs: 'Abos', messages: 'Nachrichten', tips: 'Trinkgeld', other: 'Sonstiges', revenue: 'Umsatz',
    revenueSplit: 'Umsatzverteilung', compare: 'Pro Creator', welcomeLink: 'Welcome-Messages →',
    cols: { creator: 'Creator', newSubs: 'Neue Subs', paid: 'Paid', free: 'Free', trial: 'Trial', returning: 'Rückkehrer', welcomeReplied: 'Welcome beantwortet', revenue: 'Umsatz', subs: 'Abos', sales: 'Käufe', avgSale: 'Ø Kauf', tips: 'Trinkgeld' },
    subsLink: 'Subs',
    paidHint: 'Fan hat bezahlt (auch mit Rabatt-Promo)', trialHint: 'kostenlos über Promo/Free-Trial', freeHint: 'kostenlos ohne Promo (Free-Account)',
    footnote: (replied: number, checked: number) => `Neue Subs = Erst-Abos und Rückkehrer, ohne Verlängerungen (wie CreatorHero). Paid = Fan hat bezahlt, auch mit Rabatt-Promo. Trial = kostenlos über Promo oder Free-Trial-Link. Free = kostenlos ohne Promo. Welcome beantwortet: ${replied} von ${checked} geprüften Erst-Abos.`,
  },
  subs: {
    title: 'Neue Subs',
    intro: 'Wer abonniert hat, welcher Typ, und wie viele davon auf die Welcome-Message geantwortet haben.',
    funnelTitle: 'Vom Abo zur Antwort',
    stepNew: 'Neue Subs', stepFirst: 'Erst-Abos', stepChecked: 'Welcome geprüft', stepReplied: 'Geantwortet',
    stepNewHint: 'Alle neuen Abos, ohne Verlängerungen', stepFirstHint: 'Ohne Rückkehrer, sie bekommen keine Welcome-Message',
    stepCheckedHint: 'Chat vom Tool ausgelesen', stepRepliedHint: 'Fan hat nach dem Abo geschrieben',
    breakdownTitle: 'Neue Subs aufgeschlüsselt', ofNew: 'der neuen Subs',
    breakdownHint: 'Jedes neue Abo ist entweder ein Erst-Abo oder ein Rückkehrer. Pro Gruppe: wer seit dem Abo auf unsere erste Nachricht (Welcome-Message oder Chatter) geantwortet hat und wer nicht. Prozent der geprüften Chats.',
    groups: { first: 'Erst-Abos', returning: 'Rückkehrer' },
    groupHints: { first: 'noch nie abonniert', returning: 'erneut abonniert' },
    groupShort: { first: 'Erst-Abo', returning: 'Rückkehrer' },
    groupFilters: { all: 'Alle neuen Subs', first: 'Erst-Abos', returning: 'Rückkehrer' },
    statusLabels: { replied: 'Geantwortet', seen: 'Gesehen, keine Antwort', unseen: 'Nicht gesehen', no_message: 'Keine Nachricht von uns', pending: 'Noch nicht geprüft' },
    notRepliedLabel: 'Nicht geantwortet',
    byType: 'Nach Typ', replied: 'geantwortet', ofChecked: 'der geprüften', notChecked: 'noch nicht geprüft',
    chartTitle: 'Neue Subs im Verlauf', repliedLine: 'Geantwortet',
    perCreator: 'Pro Creator',
    cols: { creator: 'Creator', subs: 'Neue Subs', paid: 'Paid', free: 'Free', trial: 'Trial', first: 'Erst-Abos', firstReplied: 'Erst-Abos geantwortet', returning: 'Rückkehrer', returningReplied: 'Rückkehrer geantwortet' },
    fanList: 'Fan-Liste', fanListHint: 'Offene Fans zuerst. Mit dem Filter eingrenzen.',
    filters: { open: 'Offen', unseen: 'Nicht gesehen', seen: 'Gesehen, ignoriert', replied: 'Beantwortet', all: 'Alle' },
    fanCols: { fan: 'Fan', creator: 'Creator', subscribed: 'Abonniert', group: 'Neu / Rückkehrer', sub: 'Abo', welcome: 'Welcome-Message', lastChatter: 'Letzter Chatter' },
    free: 'Gratis/Trial', pending: 'Noch nicht geprüft', replyAt: 'Antwort', checked: 'geprüft', openChat: 'Chat öffnen', noLink: 'kein Link', noRows: 'Keine Subs für diesen Filter.',
    footnote: 'Die Fan-Liste zeigt jedes neue Abo im Zeitraum, Erst-Abos und Rückkehrer, damit die Filter zu den Zahlen oben passen. Rückkehrer bekommen meist keine automatische Welcome-Message; bei ihnen prüft das Tool, ob sie seit dem erneuten Abo eine Nachricht von uns gesehen oder beantwortet haben. „Gesehen“ heißt: OnlyFans zeigt zwei Haken bei mindestens einer unserer Nachrichten seit dem Abo. Neue Abos werden 48 Stunden lang nachgeprüft, spätere Antworten kommen über den Webhook. „Chat öffnen“ öffnet den Fan-Chat auf OnlyFans; in der OnlyMonsters-Browser-App landet er in der Session des Creators.',
    fanFallback: (id: string) => `Fan ${id}`,
  },
  welcome: {
    title: 'Welcome-Messages',
    intro: 'Wie viele Erst-Abos die Welcome-Message sehen und beantworten.',
    funnelTitle: 'Welcome-Message-Trichter',
    stepSubs: 'Erst-Abos', stepSent: 'Welcome gesendet', stepSeen: 'Gesehen', stepReplied: 'Geantwortet',
    stepSubsHint: 'Geprüfte Erst-Abos im Zeitraum', stepSentHint: 'Nachricht von uns nach dem Abo', stepSeenHint: 'Zwei Haken oder Antwort', stepRepliedHint: 'Fan hat zurückgeschrieben',
    omRate: 'Antwortquote laut OnlyMonsters', omRateHint: 'aktive Welcome-Messages, seit Start',
    chartTitle: 'Antwortquote', ownLine: 'Eigene Auswertung: geantwortet ÷ geprüfte Subs', omLine: 'OnlyMonsters: neue Antworten ÷ neue Welcome-Messages (Tagesdifferenz)',
    perCreator: 'Pro Creator',
    cols: { creator: 'Creator', subs: 'Erst-Abos', checked: 'Geprüft', sent: 'Welcome gesendet', seen: 'Gesehen, ignoriert', unseen: 'Nicht gesehen', noMessage: 'Keine Nachricht', replied: 'Geantwortet', rate: 'Antwortquote', omRate: 'OM-Quote' },
    daily: 'Pro Tag', day: 'Tag', omSent: 'OM gesendet', omReplied: 'OM Antworten', omRateCol: 'OM-Quote',
    campaigns: 'Aktive Welcome-Messages laut OnlyMonsters (seit Start)', noSnapshot: 'Noch kein Stand gespeichert. Klick auf „Jetzt aktualisieren“.',
    campCols: { creator: 'Creator', status: 'Status', since: 'Seit', targeted: 'Empfänger', sent: 'Gesendet', replied: 'Antworten', rate: 'Antwortquote', asOf: 'Stand' },
    footnote: 'Eigene Auswertung: Für jedes Erst-Abo wird der Chat gelesen. „Geantwortet“ = der Fan hat nach dem Abo geschrieben, „Gesehen, ignoriert“ = zwei Haken, keine Antwort, „Nicht gesehen“ = ein Haken. Rückkehrer sind nicht enthalten. OM-Spalten: Differenz der OnlyMonsters-Summen zwischen zwei Tagen; sie erscheinen ab dem zweiten Tag mit Abgleich, davor „—“.',
    campaignNote: 'Zahlen zur ersten Welcome-Nachricht, wie in OnlyMonsters unter Auto Messages. OnlyMonsters zeigt dort teils eine niedrigere Quote, weil es auch Folge-Nachrichten mitzählt.',
    fansLink: 'Einzelne Fans: Neue Subs',
  },
  chatter: {
    title: 'Chatter',
    intro: 'Kennzahlen pro Chatter aus OnlyMonsters, definiert wie in den OnlyMonsters Team Metrics.',
    noData: 'Noch keine Chatter-Daten. Klick auf „Jetzt aktualisieren“; der erste Abgleich holt die letzten 30 Tage.',
    revenue: 'Umsatz durch Chatter', revenueHint: 'PPV, Posts, Trinkgeld', perHour: 'Umsatz pro Stunde', perHourHint: (h: number) => `Umsatz ÷ ${h} Std. pro Schicht`,
    ppv: 'PPV gesendet → verkauft', responseTime: 'Ø Antwortzeit', responseHint: 'Antworten innerhalb 60 Min.',
    messages: 'Gesendete Nachrichten', activeChatters: 'Aktive Chatter',
    perDay: 'Umsatz pro Tag', perChatter: 'Pro Chatter',
    cols: { chatter: 'Chatter', revenue: 'Umsatz', perHour: 'Umsatz / Std.', shifts: 'Schichten', ppvSent: 'PPV gesendet', ppvSold: 'PPV verkauft', buyRate: 'Kaufquote', ppvRevenue: 'PPV-Umsatz', avgPpv: 'Ø verkaufter PPV', tips: 'Trinkgeld', messages: 'Nachrichten', chats: 'Chats', response: 'Ø Antwortzeit' },
    footnote: (h: number) => `Quelle: OnlyMonsters Team Metrics. Umsatz = verkaufte PPV-Nachrichten + verkaufte Posts + Trinkgeld, die OnlyMonsters dem Chatter zuordnet. Umsatz pro Stunde = Umsatz ÷ (${h} Std. × Tage mit Aktivität). Kaufquote = PPV verkauft ÷ PPV gesendet (OnlyMonsters „PPV Open Rate“); sie steigt mit passenden Preisen, gutem Timing und warmen Chats. Ø Antwortzeit zählt Antworten innerhalb 60 Minuten, wie OnlyMonsters. Chats = Fans, denen der Chatter selbst geschrieben hat. Chatter ohne Aktivität im Zeitraum sind ausgeblendet.`,
  },
  traffic: {
    title: 'Social Media',
    intro: (tz: string) => `Daten aus dem Social Tracker, Tage nach ${tz}. Pflege der Accounts und Reel-Details im`,
    readError: 'Social-Tracker-Daten nicht lesbar:', noAccess: 'Keine Social-Accounts sichtbar. Der Social Tracker zeigt Daten nur für E-Mails auf seiner Team-Liste; deine E-Mail muss dort eingetragen sein.',
    opens: 'Link-Aufrufe', opensHint: 'Besuche der Link-Seite', clicks: 'Klicks zu OnlyFans', clicksOf: (p: string) => `${p} der Aufrufe`, clicksSrc: 'aus GAML bzw. OnlyMonsters',
    subs: 'Neue Subs über Links', subsHint: (r: number, p: string) => `${r} Rückkehrer · ${p} der Klicks`, spent: 'Umsatz dieser Fans', spentHint: 'bisher ausgegeben, laut OnlyMonsters',
    opensClicks: 'Aufrufe und Klicks', views: 'Aufrufe', clicksShort: 'Klicks', subsChart: 'Neue Subs über Tracking-Links', newSubs: 'Neue Subs',
    perAccount: 'Pro Account',
    cols: { account: 'Account', creator: 'Creator', followers: 'Follower', change: 'Veränderung', opens: 'Aufrufe', clicks: 'Klicks', newSubs: 'Neue Subs', returning: 'Rückkehrer', conv: 'Klick → Sub', spent: 'Umsatz Fans', link: 'OM-Tracking-Link' },
    asOf: 'Stand', totalLink: (c: string, s: string) => `gesamt ${c} Klicks · ${s} Subs`, inactive: ' · inaktiv', notLinked: 'nicht verknüpft',
    footnote: 'Aufrufe und Klicks: GAML hat Vorrang; ohne GAML zählen Safari-Redirect (Aufrufe) und OnlyMonsters (Klicks), nichts wird doppelt addiert. Subs: Abos über den OnlyMonsters-Tracking-Link des Accounts, „Neue Subs“ = Erst-Abo, „Rückkehrer“ = erneutes Abo. Follower bei Instagram nur aus RocketAPI. Accounts ohne verknüpften Tracking-Link zeigen bei Subs „—“.',
    sources: 'Datenquellen des Social Trackers', srcCols: { source: 'Quelle', last: 'Letzter Lauf', status: 'Status', lastOk: 'Letzter Erfolg', note: 'Hinweis' },
    ok: 'ok', partial: 'teilweise', failed: 'Fehler', latestFollowers: (d: string) => `Neueste Follower-Zahl vom ${d}`,
  },
  status: { replied: 'Beantwortet', seen: 'Gesehen, keine Antwort', unseen: 'Nicht gesehen', no_message: 'Keine Welcome-Message' },
  notes: { show: 'Notizen', hide: 'Notizen ausblenden', loading: 'Lädt…', none: 'Keine Notizen in OnlyMonsters.', pinned: 'angepinnt' },
  login: {
    welcome: 'Willkommen zurück', linkIntro: 'Du bekommst einen sicheren Login-Link per E-Mail.', pwIntro: 'Melde dich mit deinem Passwort an.', method: 'Login-Methode',
    emailLink: 'E-Mail-Link', password: 'Passwort', email: 'E-Mail', wait: 'Bitte warten…', signIn: 'Anmelden', sendLink: 'Login-Link senden',
    linkSent: 'Login-Link verschickt. Schau in dein Postfach.', failed: 'Anmeldung fehlgeschlagen.',
  },
  denied: { title: 'Kein Zugang', text: 'Diese E-Mail ist nicht im Team freigeschaltet. Bitte wende dich an Tan.' },
};

export const DICTS: Record<Lang, Dict> = { en, de };
export const dict = (lang: Lang) => DICTS[lang];

// Formatierung passend zur Sprache
export const fmtNum = (lang: Lang, v: number | null | undefined) => v == null ? '—' : new Intl.NumberFormat(LOCALE[lang]).format(v);
export const fmtMoney = (lang: Lang, v: number | null | undefined) => v == null ? '—' : new Intl.NumberFormat(LOCALE[lang], { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v);
export const fmtShortDay = (lang: Lang, day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const fmtWeekday = (lang: Lang, day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(LOCALE[lang], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// Antwortzeit präzise mit Sekunden: 45s, 2m 05s, 1h 03m 10s
export function fmtDuration(sec: number | null | undefined) {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '—';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h) return `${h}h ${pad(m)}m ${pad(r)}s`;
  if (m) return `${m}m ${pad(r)}s`;
  return `${r}s`;
}

// Zeitraum als lesbarer Text, z. B. "Dec 3, 0:00 – 23:59"
export function fmtRangeSpan(lang: Lang, fromDay: string, toDay: string) {
  if (fromDay === toDay) return `${fmtWeekday(lang, fromDay)}, 0:00 – 23:59`;
  return `${fmtShortDay(lang, fromDay)} – ${fmtShortDay(lang, toDay)}`;
}
