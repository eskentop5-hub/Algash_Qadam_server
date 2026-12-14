import { describe, expect, it } from 'vitest';
import { askMessage, kzMobile } from '../shared/ask';

describe('готовое сообщение организации', () => {
  it('без имени, телефона и школы; с классом, местом и направлением; визит с учителем или родителем', () => {
    const m = askMessage({ lang: 'ru', grade: 8, place: 'п.Белколь', direction: 'IT и данные', org: 'Колледж' });
    expect(m).toContain('Я учусь в 8 классе (п.Белколь).');
    expect(m).toContain('п.Белколь');
    expect(m).toContain('«IT и данные»');
    expect(m).toContain('учителем или родителем');
    expect(m).not.toMatch(/\+7|@|школа №/);
  });
  it('по-казахски и без класса, если его нет', () => {
    const m = askMessage({ lang: 'kk', place: 'Белкөл к.', direction: 'IT', org: 'Колледж' });
    expect(m).toContain('Сәлеметсіз бе');
    expect(m).toContain('мектеп оқушысымын');
  });
  it('WhatsApp только для мобильных номеров Казахстана', () => {
    expect(kzMobile('+7 701 123 45 67')).toBe('77011234567');
    expect(kzMobile('8 777 123 45 67')).toBe('77771234567');
    expect(kzMobile('+7 7242 23-53-92')).toBeNull();
    expect(kzMobile('+7 (7172) 74-21-00')).toBeNull();
  });
});
