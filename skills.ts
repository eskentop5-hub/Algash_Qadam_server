// Небольшой двуязычный словарь навыков (идея: открытая локализуемая модель навыков, как у Tabiya;
// сама таксономия не подключается и не копируется). Словарь связывает интерес школьника,
// навык, который развивает возможность, и достижения, которые школьник добавил сам.
// Казахские названия написаны ИИ и ждут проверки носителем языка.
import type { Bilingual, Interest } from './types';

export interface Skill { id: string; name: Bilingual; hint: Bilingual; interests: Interest[] }

export const SKILLS: Skill[] = [
  { id: 'coding', name: { ru: 'Программирование', kk: 'Бағдарламалау' }, hint: { ru: 'написать простой код или сайт', kk: 'қарапайым код немесе сайт жазу' }, interests: ['tech'] },
  { id: 'data', name: { ru: 'Работа с данными', kk: 'Деректермен жұмыс' }, hint: { ru: 'собрать таблицу, найти закономерность', kk: 'кесте құрастыру, заңдылық табу' }, interests: ['tech', 'public'] },
  { id: 'design', name: { ru: 'Дизайн и портфолио', kk: 'Дизайн және портфолио' }, hint: { ru: 'показать свои работы', kk: 'өз жұмыстарыңды көрсету' }, interests: ['creative'] },
  { id: 'media', name: { ru: 'Фото, видео, тексты', kk: 'Фото, видео, мәтін' }, hint: { ru: 'сделать материал для публикации', kk: 'жариялауға материал жасау' }, interests: ['creative', 'public'] },
  { id: 'tech_ops', name: { ru: 'Работа с оборудованием', kk: 'Жабдықпен жұмыс' }, hint: { ru: 'понять, как устроен станок или линия', kk: 'станок немесе желі қалай жұмыс істейтінін түсіну' }, interests: ['industry', 'energy'] },
  { id: 'safety', name: { ru: 'Техника безопасности', kk: 'Қауіпсіздік техникасы' }, hint: { ru: 'знать правила на производстве', kk: 'өндірістегі ережелерді білу' }, interests: ['industry', 'energy', 'agro'] },
  { id: 'measure', name: { ru: 'Измерения и расчёты', kk: 'Өлшеу және есептеу' }, hint: { ru: 'измерить, посчитать, проверить', kk: 'өлшеу, санау, тексеру' }, interests: ['industry', 'energy', 'tech'] },
  { id: 'agro_basics', name: { ru: 'Основы сельского хозяйства', kk: 'Ауыл шаруашылығы негіздері' }, hint: { ru: 'почвы, культуры, уход за растениями', kk: 'топырақ, дақылдар, өсімдікке күтім' }, interests: ['agro'] },
  { id: 'first_aid', name: { ru: 'Первая помощь', kk: 'Алғашқы көмек' }, hint: { ru: 'базовые приёмы помощи', kk: 'көмектің негізгі тәсілдері' }, interests: ['medicine'] },
  { id: 'care', name: { ru: 'Забота и общение с людьми', kk: 'Адамдарға қамқорлық және қарым-қатынас' }, hint: { ru: 'слушать, объяснять, поддерживать', kk: 'тыңдау, түсіндіру, қолдау' }, interests: ['medicine', 'education', 'public'] },
  { id: 'teaching', name: { ru: 'Объяснять другим', kk: 'Басқаларға түсіндіру' }, hint: { ru: 'провести мини-занятие', kk: 'шағын сабақ өткізу' }, interests: ['education'] },
  { id: 'teamwork', name: { ru: 'Работа в команде', kk: 'Топпен жұмыс' }, hint: { ru: 'договориться и довести дело до конца', kk: 'келісіп, істі аяқтау' }, interests: ['public', 'education', 'industry'] },
  { id: 'organizing', name: { ru: 'Организация событий', kk: 'Іс-шараларды ұйымдастыру' }, hint: { ru: 'собрать людей и провести встречу', kk: 'адамдарды жинап, кездесу өткізу' }, interests: ['public', 'creative'] },
  { id: 'communication', name: { ru: 'Разговор со взрослыми', kk: 'Үлкендермен сөйлесу' }, hint: { ru: 'задать вопрос специалисту, написать организации', kk: 'маманға сұрақ қою, ұйымға жазу' }, interests: ['tech', 'industry', 'agro', 'energy', 'medicine', 'education', 'creative', 'public'] },
];

export const SKILL_IDS = SKILLS.map((s) => s.id);
export const skillById = (id: string) => SKILLS.find((s) => s.id === id);
export const skillsForInterest = (i: Interest) => SKILLS.filter((s) => s.interests.includes(i));
