import type { CategoryId } from '../types';

export type WarehouseGroupId =
  | 'electrics-sensors'
  | 'lighting-led'
  | 'starters-alternators'
  | 'ignition'
  | 'cooling-heating'
  | 'body-interior'
  | 'brake-system'
  | 'suspension-steering'
  | 'engine-service'
  | 'oils-batteries';

export interface WarehouseGroupMeta {
  id: WarehouseGroupId;
  label: string;
  shortLabel: string;
  categoryId: CategoryId;
  examples: string;
  image?: string;
}

export interface DynamicCatalogSubcategory {
  label: string;
  query: string;
  count: number;
}

export interface DynamicCatalogGroup extends WarehouseGroupMeta {
  count: number;
  subcategories: DynamicCatalogSubcategory[];
}

export const WAREHOUSE_GROUP_ORDER: WarehouseGroupId[] = [
  'electrics-sensors',
  'lighting-led',
  'cooling-heating',
  'body-interior',
  'engine-service',
  'brake-system',
  'suspension-steering',
  'ignition',
  'starters-alternators',
  'oils-batteries',
];

export const WAREHOUSE_GROUP_META: Record<WarehouseGroupId, WarehouseGroupMeta> = {
  'electrics-sensors': {
    id: 'electrics-sensors',
    label: 'Автоелектрика та датчики',
    shortLabel: 'Автоелектрика',
    categoryId: 'electrics-lighting',
    examples: 'Запобіжники · реле · датчики · розʼєми та клеми',
    image: '/src/assets/images/cat_electrics_lighting_1798017962306.jpg',
  },
  'lighting-led': {
    id: 'lighting-led',
    label: 'Освітлення та LED-лампи',
    shortLabel: 'Освітлення та LED',
    categoryId: 'electrics-lighting',
    examples: 'Світлодіодні LED-лампи · автолампи · фари та ліхтарі',
    image: '/src/assets/images/cat_electrics_lighting_1798017962306.jpg',
  },
  'cooling-heating': {
    id: 'cooling-heating',
    label: 'Опалення та охолодження',
    shortLabel: 'Опалення та охолодження',
    categoryId: 'cooling-heating',
    examples: 'Приводи заслонок · моторчики пічки · радіатори · термостати',
    image: '/src/assets/images/cat_cooling_heating_1798017963496.jpg',
  },
  'body-interior': {
    id: 'body-interior',
    label: 'Деталі кузова та салону',
    shortLabel: 'Кузов та салон',
    categoryId: 'engine-service',
    examples: 'Кліпси · пістони · деталі дзеркал · кріплення та 3D-деталі',
  },
  'engine-service': {
    id: 'engine-service',
    label: 'Двигун та ТО',
    shortLabel: 'Двигун та ТО',
    categoryId: 'engine-service',
    examples: 'Фільтри · ремені · ролики · помпи · прокладки',
    image: '/src/assets/images/cat_engine_service_1798017961728.jpg',
  },
  'brake-system': {
    id: 'brake-system',
    label: 'Гальмівна система',
    shortLabel: 'Гальма',
    categoryId: 'brake-system',
    examples: 'Колодки · диски · супорти · шланги',
    image: '/src/assets/images/cat_brake_system_1798017963528.jpg',
  },
  'suspension-steering': {
    id: 'suspension-steering',
    label: 'Ходова частина та рульове',
    shortLabel: 'Ходова та рульове',
    categoryId: 'suspension-steering',
    examples: 'Амортизатори · важелі · кульові опори · підшипники',
    image: '/src/assets/images/cat_suspension_steering_1798017961136.jpg',
  },
  ignition: {
    id: 'ignition',
    label: 'Система запалювання',
    shortLabel: 'Запалювання',
    categoryId: 'engine-service',
    examples: 'Свічки запалювання · котушки · високовольтні проводи',
    image: '/src/assets/images/cat_engine_service_1798017961728.jpg',
  },
  'starters-alternators': {
    id: 'starters-alternators',
    label: 'Стартери та генератори',
    shortLabel: 'Стартери / генератори',
    categoryId: 'electrics-lighting',
    examples: 'Стартери · генератори · реле-регулятори',
    image: '/src/assets/images/cat_electrics_lighting_1798017962306.jpg',
  },
  'oils-batteries': {
    id: 'oils-batteries',
    label: 'Мастила, рідини та АКБ',
    shortLabel: 'Мастила та АКБ',
    categoryId: 'oils-chemicals-batteries',
    examples: 'Моторні оливи · антифризи · автохімія · АКБ',
  },
};

export interface ClassifiableWarehouseItem {
  title: string;
  description?: string;
  sku?: string;
  categoryId?: CategoryId;
}

export function classifyWarehouseItemGroup(item: ClassifiableWarehouseItem): WarehouseGroupId {
  const t = `${item.title || ''} ${item.description || ''}`.toLowerCase();

  // Check connectors, fuses, relays & sensors first (so "Роз'єм ДХО фар" stays in electrics, not lighting)
  if (/запобіжн|предохранител|fuse|роз['’`]?єм|розєм|разъем|клем|коннектор|реле|датчик|провод|ізолент|ізоляційн|термоусад|гофр|abs|sensor/.test(t)) {
    return 'electrics-sensors';
  }
  if (/стартер|генератор|alternator|starter/.test(t)) {
    return 'starters-alternators';
  }
  if (/свічк|свеч|котушк|катушк|запалюван|spark|ignition/.test(t)) {
    return 'ignition';
  }
  if (/світлодіод|led|ламп|автоламп|torssen|торссен|osram|фара|ліхтар|ксенон|bulb|\bh7\b|\bh11\b|\bh4\b|\bw5w\b/.test(t)) {
    return 'lighting-led';
  }
  if (/пічк|обігрівач|отопител|актуатор|заслонк|радіатор|термостат|патрубок|вентилятор|охолодж|кондиціонер|coolant|radiator/.test(t)) {
    return 'cooling-heating';
  }
  if (/кліпс|пістон|кріплен|шестерн|дзеркал|арки|крил|бампер|молдинг|ручк|замок|склопідйом|3d|3д/.test(t)) {
    return 'body-interior';
  }
  if (/колодк|гальм|тормоз|супорт|brake|caliper|rotor/.test(t)) {
    return 'brake-system';
  }
  if (/амортизат|важіл|важіль|рычаг|кульов|рульов|тяга|накінеч|підшипник|ступиц|пружин|стійк|shock|bearing/.test(t)) {
    return 'suspension-steering';
  }
  if (/олив|мастил|антифриз|акумулятор|акб|рідина|автохім|5w-|0w-|10w-|oil|battery|agm/.test(t)) {
    return 'oils-batteries';
  }
  if (/фільтр|ремін|ремен|ролик|помп|прокладк|грм|сальник|filter/.test(t)) {
    return 'engine-service';
  }

  // Fallback by existing CategoryId
  switch (item.categoryId) {
    case 'brake-system':
      return 'brake-system';
    case 'suspension-steering':
      return 'suspension-steering';
    case 'electrics-lighting':
      return 'electrics-sensors';
    case 'cooling-heating':
      return 'cooling-heating';
    case 'oils-chemicals-batteries':
      return 'oils-batteries';
    default:
      return 'engine-service';
  }
}

const SUBCATEGORY_RULES: Record<WarehouseGroupId, Array<{ label: string; query: string; re: RegExp }>> = {
  'electrics-sensors': [
    { label: 'Запобіжники', query: 'Запобіжник', re: /запобіжн|предохранител|fuse/i },
    { label: 'Розʼєми та клеми', query: "Роз'єм", re: /роз['’`]?єм|розєм|разъем|клем|коннектор/i },
    { label: 'Реле', query: 'Реле', re: /реле/i },
    { label: 'Датчики', query: 'Датчик', re: /датчик|sensor|abs/i },
    { label: 'Ізоляційні матеріали', query: 'Ізоляційна стрічка', re: /ізолент|ізоляційн|термоусад|гофр/i },
  ],
  'lighting-led': [
    { label: 'Світлодіодні LED-лампи', query: 'LED-лампи', re: /світлодіод|led|torssen|торссен/i },
    { label: 'Автолампи', query: 'Автолампа', re: /автоламп|osram|(?<!світлодіодні )лампи/i },
    { label: 'Фари та ліхтарі', query: 'Фара', re: /фара|ліхтар/i },
  ],
  'cooling-heating': [
    { label: 'Приводи та моторчики пічки', query: 'Обігрівач', re: /пічк|обігрівач|отопител|актуатор|заслонк/i },
    { label: 'Радіатори', query: 'Радіатор', re: /радіатор/i },
    { label: 'Термостати', query: 'Термостат', re: /термостат/i },
  ],
  'body-interior': [
    { label: 'Кліпси та кріплення', query: 'Кліпса', re: /кліпс|пістон|кріплен/i },
    { label: 'Деталі дзеркал', query: 'Дзеркало', re: /дзеркал|шестерн/i },
    { label: '3D-деталі', query: '3D-деталь', re: /3d|3д/i },
  ],
  'engine-service': [
    { label: 'Фільтри', query: 'Фільтр', re: /фільтр|filter/i },
    { label: 'Ремені та ролики', query: 'Ремінь', re: /ремін|ремен|ролик|грм/i },
    { label: 'Помпи та прокладки', query: 'Помпа', re: /помп|прокладк/i },
  ],
  'brake-system': [
    { label: 'Гальмівні колодки', query: 'Гальмівні колодки', re: /колодк/i },
    { label: 'Гальмівні диски', query: 'Гальмівний диск', re: /диск/i },
    { label: 'Супорти та шланги', query: 'Гальмівний супорт', re: /супорт|шланг/i },
  ],
  'suspension-steering': [
    { label: 'Амортизатори', query: 'Амортизатор', re: /амортизат|стійк/i },
    { label: 'Важелі та кульові', query: 'Важіль', re: /важіл|важіль|рычаг|кульов/i },
    { label: 'Підшипники', query: 'Підшипник', re: /підшипник|ступиц/i },
    { label: 'Рульові тяги', query: 'Рульова тяга', re: /тяга|рульов|накінеч/i },
  ],
  ignition: [
    { label: 'Свічки запалювання', query: 'Свічка запалювання', re: /свічк|свеч|spark/i },
    { label: 'Котушки запалювання', query: 'Котушка запалювання', re: /котушк|катушк|coil/i },
  ],
  'starters-alternators': [
    { label: 'Стартери', query: 'Стартер', re: /стартер|starter/i },
    { label: 'Генератори', query: 'Генератор', re: /генератор|alternator/i },
  ],
  'oils-batteries': [
    { label: 'Моторні оливи', query: 'Моторна олива', re: /олив|мастил|5w-|0w-|10w-/i },
    { label: 'Антифризи', query: 'Антифриз', re: /антифриз/i },
    { label: 'Акумулятори', query: 'Акумулятор', re: /акумулятор|акб|agm/i },
  ],
};

/**
 * Builds the storefront's dynamic catalog groups strictly from real in-stock STO warehouse items.
 * Empty groups (count === 0) are completely excluded.
 */
export function buildDynamicCatalogGroups(items: ClassifiableWarehouseItem[]): DynamicCatalogGroup[] {
  const buckets = new Map<WarehouseGroupId, ClassifiableWarehouseItem[]>();
  for (const item of items) {
    const groupId = classifyWarehouseItemGroup(item);
    const list = buckets.get(groupId) || [];
    list.push(item);
    buckets.set(groupId, list);
  }

  const groups: DynamicCatalogGroup[] = [];
  for (const groupId of WAREHOUSE_GROUP_ORDER) {
    const groupItems = buckets.get(groupId);
    if (!groupItems || groupItems.length === 0) continue;
    const meta = WAREHOUSE_GROUP_META[groupId];

    const subcategories: DynamicCatalogSubcategory[] = [];
    for (const rule of SUBCATEGORY_RULES[groupId]) {
      const matchedCount = groupItems.filter((it) =>
        rule.re.test(`${it.title || ''} ${it.description || ''}`)
      ).length;
      if (matchedCount > 0) {
        subcategories.push({ label: rule.label, query: rule.query, count: matchedCount });
      }
    }

    groups.push({
      ...meta,
      count: groupItems.length,
      subcategories,
    });
  }

  return groups;
}
