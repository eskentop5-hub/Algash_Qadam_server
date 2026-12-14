// Направления для анализа. Для каждого: связь с интересами каталога, вид деятельности в статистике зарплат
// (только те, для которых у нас есть официальное число), запрос к OpenStreetMap для карты и типичный путь без сроков и сумм.
import type { Interest } from './types';

export type SectorKey = 'mining' | 'finance' | 'ict' | 'science_tech' | 'transport' | 'health' | 'arts' | 'education';

export interface Direction {
  id: string;
  name: { ru: string; kk: string };
  interests: Interest[];
  sector?: SectorKey; // нет: в источнике нет зарплаты для этого вида деятельности
  osm: string[];      // фильтры Overpass для точек на карте
  path: { ru: string[]; kk: string[] }; // типичные шаги, без сроков и зарплат
}

export const DIRECTIONS: Direction[] = [
  { id: 'it', name: { ru: 'IT и данные', kk: 'IT және деректер' }, interests: ['tech'], sector: 'ict',
    osm: ['["office"~"^(it|telecommunication)$"]', '["amenity"~"^(college|university)$"]'],
    path: { ru: ['колледж или вуз по IT', 'учебные проекты и стажировка', 'младший специалист', 'специалист'], kk: ['IT бойынша колледж немесе ЖОО', 'оқу жобалары және тағылымдама', 'кіші маман', 'маман'] } },
  { id: 'engineering', name: { ru: 'Инженерия и производство', kk: 'Инженерия және өндіріс' }, interests: ['industry'], sector: 'science_tech',
    osm: ['["man_made"="works"]', '["industrial"]', '["office"="engineer"]', '["amenity"="college"]'],
    path: { ru: ['технический колледж или вуз', 'практика на предприятии', 'техник или младший инженер', 'инженер'], kk: ['техникалық колледж немесе ЖОО', 'кәсіпорында практика', 'техник немесе кіші инженер', 'инженер'] } },
  { id: 'energy', name: { ru: 'Нефть, газ, горное дело, энергетика', kk: 'Мұнай, газ, тау-кен, энергетика' }, interests: ['energy', 'industry'], sector: 'mining',
    osm: ['["power"="plant"]', '["industrial"~"^(oil|gas|mine|refinery|power)$"]', '["office"="energy_supplier"]'],
    path: { ru: ['колледж или вуз по профилю', 'практика на месторождении или станции', 'оператор или техник', 'инженер'], kk: ['бейіні бойынша колледж немесе ЖОО', 'кен орнында немесе станцияда практика', 'оператор немесе техник', 'инженер'] } },
  { id: 'agro', name: { ru: 'Агро и пищевое производство', kk: 'Агро және тамақ өндірісі' }, interests: ['agro'],
    osm: ['["shop"="agrarian"]', '["industrial"~"^(food|dairy|agriculture|slaughterhouse|bakery)$"]', '["amenity"="veterinary"]', '["office"="agriculture"]'],
    path: { ru: ['аграрный колледж или вуз', 'практика в хозяйстве или на производстве', 'агроном, ветеринар или технолог', 'руководитель участка'], kk: ['аграрлық колледж немесе ЖОО', 'шаруашылықта немесе өндірісте практика', 'агроном, ветеринар немесе технолог', 'учаске басшысы'] } },
  { id: 'medicine', name: { ru: 'Медицина', kk: 'Медицина' }, interests: ['medicine'], sector: 'health',
    osm: ['["amenity"~"^(hospital|clinic|doctors)$"]', '["healthcare"~"^(hospital|clinic|centre|laboratory)$"]'],
    path: { ru: ['медицинский колледж или вуз', 'практика в больнице', 'медсестра или интерн', 'врач или специалист'], kk: ['медициналық колледж немесе ЖОО', 'ауруханада практика', 'мейірбике немесе интерн', 'дәрігер немесе маман'] } },
  { id: 'education', name: { ru: 'Образование', kk: 'Білім беру' }, interests: ['education'], sector: 'education',
    osm: ['["amenity"~"^(school|college|university|library)$"]'],
    path: { ru: ['педагогический колледж или вуз', 'практика в школе', 'учитель', 'наставник или методист'], kk: ['педагогикалық колледж немесе ЖОО', 'мектепте практика', 'мұғалім', 'тәлімгер немесе әдіскер'] } },
  { id: 'creative', name: { ru: 'Творчество и медиа', kk: 'Шығармашылық және медиа' }, interests: ['creative'], sector: 'arts',
    osm: ['["amenity"~"^(arts_centre|theatre|cinema|community_centre|library)$"]', '["tourism"="museum"]', '["office"="newspaper"]'],
    path: { ru: ['колледж искусств, вуз или курсы', 'портфолио и первые заказы', 'дизайнер, журналист, артист', 'ведущий специалист'], kk: ['өнер колледжі, ЖОО немесе курстар', 'портфолио және алғашқы тапсырыстар', 'дизайнер, журналист, әртіс', 'жетекші маман'] } },
  { id: 'public', name: { ru: 'Госслужба и право', kk: 'Мемлекеттік қызмет және құқық' }, interests: ['public'],
    osm: ['["office"~"^(government|lawyer|notary)$"]', '["amenity"~"^(townhall|courthouse)$"]'],
    path: { ru: ['вуз: право, госуправление', 'практика в госоргане', 'специалист', 'руководитель отдела'], kk: ['ЖОО: құқық, мемлекеттік басқару', 'мемлекеттік органда практика', 'маман', 'бөлім басшысы'] } },
  { id: 'finance', name: { ru: 'Экономика и финансы', kk: 'Экономика және қаржы' }, interests: ['public'], sector: 'finance',
    osm: ['["amenity"="bank"]', '["office"~"^(accountant|financial|insurance|tax_advisor)$"]'],
    path: { ru: ['колледж или вуз: экономика, учёт', 'практика в банке или бухгалтерии', 'бухгалтер или аналитик', 'финансист'], kk: ['колледж немесе ЖОО: экономика, есеп', 'банкте немесе бухгалтерияда практика', 'бухгалтер немесе талдаушы', 'қаржыгер'] } },
  { id: 'transport', name: { ru: 'Транспорт и логистика', kk: 'Көлік және логистика' }, interests: ['industry'], sector: 'transport',
    osm: ['["railway"="station"]', '["amenity"="bus_station"]', '["office"="logistics"]', '["aeroway"="aerodrome"]'],
    path: { ru: ['транспортный колледж или вуз', 'практика в депо, на станции или складе', 'диспетчер, техник, логист', 'начальник смены'], kk: ['көлік колледжі немесе ЖОО', 'депода, станцияда немесе қоймада практика', 'диспетчер, техник, логист', 'ауысым бастығы'] } },
];
export const DIRECTION_IDS = DIRECTIONS.map((d) => d.id);
export const directionById = (id: string) => DIRECTIONS.find((d) => d.id === id);

export const SUBJECTS = ['math', 'physics', 'informatics', 'chemistry', 'biology', 'geography', 'world_history', 'law', 'foreign_language', 'kazakh_lit', 'russian_lit', 'creative_exam'] as const;
export type Subject = (typeof SUBJECTS)[number];

// Какие направления обычно связаны с предметом. Это начальные эвристики, а не правила приёма в вузы.
export const SUBJECT_WEIGHTS: Record<Subject, Partial<Record<string, number>>> = {
  math: { it: 2, engineering: 2, finance: 2, energy: 1, transport: 1 },
  physics: { engineering: 3, energy: 3, it: 1, transport: 1 },
  informatics: { it: 3, engineering: 1 },
  chemistry: { medicine: 2, energy: 2, agro: 2, engineering: 1 },
  biology: { medicine: 3, agro: 3, education: 1 },
  geography: { transport: 2, agro: 1, energy: 1, public: 1 },
  world_history: { public: 2, education: 1, creative: 1 },
  law: { public: 3, finance: 1 },
  foreign_language: { education: 1, creative: 1, public: 1 },
  kazakh_lit: { education: 2, creative: 2, public: 1 },
  russian_lit: { education: 2, creative: 2, public: 1 },
  creative_exam: { creative: 3 },
};

export const OLYMPIAD_LEVELS = ['school', 'district', 'region', 'republic', 'international'] as const;
export type OlympiadLevel = (typeof OLYMPIAD_LEVELS)[number];
export const LEVEL_WEIGHT: Record<OlympiadLevel, number> = { school: 1, district: 1.5, region: 2, republic: 3, international: 3 };

export const OTHER_KINDS = ['project', 'volunteer', 'art', 'sport', 'language', 'other'] as const;
export type OtherKind = (typeof OTHER_KINDS)[number];
export const OTHER_WEIGHTS: Record<OtherKind, Partial<Record<string, number>>> = {
  project: { it: 1, engineering: 1 }, volunteer: { public: 1, education: 1, medicine: 1 }, art: { creative: 2 },
  sport: { education: 1 }, language: { education: 1, public: 1 }, other: {},
};
