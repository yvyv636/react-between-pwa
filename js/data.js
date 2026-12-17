/*
 * 反应之间 RE:ACT — 科学数据
 * 方程、微观模型、生活线索与注释均为静态教学内容，可离线使用。
 * 说明：canvas 中的粒子排布是示意模型，不是按真实比例或时间尺度绘制。
 */
(function () {
  'use strict';

  const ELEMENTS = {
    H:  { name: '氢', atomic: 1,  color: '#f8f4e7', light: '#ffffff', dark: '#cbc6b5', text: '#142d26', radius: 0.64 },
    C:  { name: '碳', atomic: 6,  color: '#56687f', light: '#8ea0b7', dark: '#314255', text: '#ffffff', radius: 0.86 },
    O:  { name: '氧', atomic: 8,  color: '#ff6258', light: '#ff9b89', dark: '#ca3833', text: '#fffaf2', radius: 0.98 },
    Na: { name: '钠', atomic: 11, color: '#b18bf3', light: '#d8c1ff', dark: '#7d5bc8', text: '#1a1433', radius: 1.03 },
    Mg: { name: '镁', atomic: 12, color: '#d7f45b', light: '#f1ffa6', dark: '#9fbc37', text: '#1a2d1a', radius: 1.02 },
    S:  { name: '硫', atomic: 16, color: '#f2ce4f', light: '#ffec9a', dark: '#c49d2d', text: '#2a210a', radius: 0.96 },
    Fe: { name: '铁', atomic: 26, color: '#8baec9', light: '#c2dcec', dark: '#567b98', text: '#0e2433', radius: 1.02 },
    Cu: { name: '铜', atomic: 29, color: '#f09a5f', light: '#ffc99d', dark: '#c06c39', text: '#2b160b', radius: 1.02 },
    Mn: { name: '锰', atomic: 25, color: '#b992de', light: '#ddc3f6', dark: '#7d5ca4', text: '#21152f', radius: 1.00 }
  };

  /*
   * 分子/离子示意模型
   * x, y 以「氧原子半径」为 1 个单位；charge 只用于画在原子旁的小上标。
   * bonds: [atomA, atomB, order]，order 为 1 / 2 / 'ionic'。
   */
  const MOLECULES = {
    h2o2: {
      label: 'H₂O₂',
      atoms: [
        { el: 'O', x: -0.65, y: 0 }, { el: 'O', x: 0.65, y: 0 },
        { el: 'H', x: -1.45, y: -0.72 }, { el: 'H', x: 1.45, y: 0.72 }
      ],
      bonds: [[0, 1, 1], [0, 2, 1], [1, 3, 1]]
    },
    h2o: {
      label: 'H₂O',
      atoms: [
        { el: 'O', x: 0, y: 0.22 }, { el: 'H', x: -1.0, y: -0.5 }, { el: 'H', x: 1.0, y: -0.5 }
      ],
      bonds: [[0, 1, 1], [0, 2, 1]]
    },
    h2: {
      label: 'H₂',
      atoms: [{ el: 'H', x: -0.67, y: 0 }, { el: 'H', x: 0.67, y: 0 }],
      bonds: [[0, 1, 1]]
    },
    o2: {
      label: 'O₂',
      atoms: [{ el: 'O', x: -0.72, y: 0 }, { el: 'O', x: 0.72, y: 0 }],
      bonds: [[0, 1, 2]]
    },
    co2: {
      label: 'CO₂',
      atoms: [{ el: 'C', x: 0, y: 0 }, { el: 'O', x: -1.35, y: 0 }, { el: 'O', x: 1.35, y: 0 }],
      bonds: [[0, 1, 2], [0, 2, 2]]
    },
    ch4: {
      label: 'CH₄',
      atoms: [
        { el: 'C', x: 0, y: 0 },
        { el: 'H', x: -1.1, y: -0.95 }, { el: 'H', x: 1.1, y: -0.95 },
        { el: 'H', x: -1.1, y: 0.95 }, { el: 'H', x: 1.1, y: 0.95 }
      ],
      bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]]
    },
    nahco3: {
      label: 'NaHCO₃',
      atoms: [
        { el: 'Na', x: -2.0, y: 1.0, charge: '+' },
        { el: 'C', x: -0.15, y: 0.05 },
        { el: 'O', x: -0.5, y: -1.25 },
        { el: 'O', x: 1.25, y: 0.25 },
        { el: 'O', x: -1.15, y: 0.7 },
        { el: 'H', x: 2.28, y: 0.0 }
      ],
      bonds: [[1, 2, 2], [1, 3, 1], [1, 4, 1], [3, 5, 1]]
    },
    ch3cooh: {
      label: 'CH₃COOH',
      atoms: [
        { el: 'C', x: -2.05, y: 0.45 }, { el: 'C', x: -0.55, y: -0.05 },
        { el: 'O', x: -0.45, y: -1.4 }, { el: 'O', x: 0.75, y: 0.4 },
        { el: 'H', x: 1.72, y: -0.05 },
        { el: 'H', x: -2.25, y: -0.7 }, { el: 'H', x: -3.1, y: 0.95 }, { el: 'H', x: -1.45, y: 1.45 }
      ],
      bonds: [[0, 1, 1], [1, 2, 2], [1, 3, 1], [3, 4, 1], [0, 5, 1], [0, 6, 1], [0, 7, 1]]
    },
    ch3coona: {
      label: 'CH₃COONa',
      atoms: [
        { el: 'C', x: -1.85, y: 0.2 }, { el: 'C', x: -0.4, y: -0.25 },
        { el: 'O', x: -0.3, y: -1.55 }, { el: 'O', x: 0.76, y: 0.35 },
        { el: 'H', x: -2.05, y: -0.95 }, { el: 'H', x: -2.85, y: 0.65 }, { el: 'H', x: -1.3, y: 1.25 },
        { el: 'Na', x: 1.96, y: 1.2, charge: '+' }
      ],
      bonds: [[0, 1, 1], [1, 2, 2], [1, 3, 1], [0, 4, 1], [0, 5, 1], [0, 6, 1]]
    },
    mg_atom: {
      label: 'Mg',
      atoms: [{ el: 'Mg', x: 0, y: 0 }],
      bonds: []
    },
    mgo: {
      label: 'MgO',
      atoms: [{ el: 'Mg', x: -1.32, y: 0 }, { el: 'O', x: 1.32, y: 0 }],
      bonds: [[0, 1, 'ionic']]
    },
    fe: {
      label: 'Fe',
      atoms: [{ el: 'Fe', x: 0, y: 0 }],
      bonds: []
    },
    cu2: {
      label: 'Cu²⁺',
      atoms: [{ el: 'Cu', x: 0, y: 0, charge: '2+' }],
      bonds: []
    },
    sulfate: {
      label: 'SO₄²⁻',
      atoms: [
        { el: 'S', x: 0, y: 0 },
        { el: 'O', x: -1.76, y: 0.46 }, { el: 'O', x: 1.76, y: 0.46 },
        { el: 'O', x: -0.1, y: -1.72 }, { el: 'O', x: 0.1, y: 1.72 }
      ],
      bonds: [[0, 1, 2], [0, 2, 2], [0, 3, 1], [0, 4, 1]]
    },
    fe2: {
      label: 'Fe²⁺',
      atoms: [{ el: 'Fe', x: 0, y: 0, charge: '2+' }],
      bonds: []
    },
    cu: {
      label: 'Cu',
      atoms: [{ el: 'Cu', x: 0, y: 0 }],
      bonds: []
    }
  };

  const REACTIONS = [
    {
      id: 'baking',
      index: '01',
      title: '小苏打 + 白醋',
      cardTitle: '小苏打 + 白醋',
      stageTitle: '厨房里的微型火山',
      stageTitleShort: '厨房里的微型火山',
      cardCategory: '厨房 · 复分解',
      cardFormula: 'NaHCO₃ + CH₃COOH → …',
      type: '复分解反应',
      energy: '吸热反应',
      energyNote: '吸热 · 温度略降',
      accent: '#ffc857',
      accent2: '#ff7c5c',
      glow: '255, 180, 76',
      condition: '常温',
      equationFoot: '常温 · 水溶液',
      duration: 5400,
      primaryAction: '倒入白醋',
      stageActionHint: '白醋与小苏打混合',
      equation: {
        left: ['NaHCO<sub>3</sub>', 'CH<sub>3</sub>COOH'],
        arrow: '常温',
        right: ['CH<sub>3</sub>COONa', 'H<sub>2</sub>O', 'CO<sub>2</sub>↑']
      },
      eqText: 'NaHCO₃ + CH₃COOH → CH₃COONa + H₂O + CO₂↑',
      lead: '酸遇见碳酸氢盐，碳酸不稳定，立刻拆成水和二氧化碳。',
      observation: '白色粉末遇醋，立刻涌出大量气泡；把气体通入澄清石灰水，石灰水变浑浊。',
      lifeTitle: '厨房里的膨松秘密',
      lifeText: '小苏打遇酸放出 CO₂：蒸馒头、做汽水、自制“火山”，都是它在吹泡泡。',
      dailyIcon: 'kitchen',
      why: 'H⁺ 与 HCO₃⁻ 结合生成碳酸（H₂CO₃）；碳酸不稳定，迅速分解成 H₂O 和 CO₂。',
      rigor: '白醋是乙酸的水溶液（通常约 3%–5%）；NaHCO₃ 与 CH₃COONa 在溶液中以 Na⁺ 和相应阴离子存在，动画按化学式合并展示，未画水合层；醋酸根的两个 C—O 键实际等同，图中只取一种经典结构式。',
      bonus: {
        mode: 'lime', label: '通入石灰水', activeLabel: '通入石灰水',
        toastTitle: '石灰水变浑浊了',
        toastText: 'CO₂ + Ca(OH)₂ → CaCO₃↓ + H₂O。白色浑浊是难溶的碳酸钙。',
        canvasLabel: '石灰水变浑浊 · 生成 CaCO₃↓'
      },
      reactants: ['nahco3', 'ch3cooh'],
      products: ['ch3coona', 'h2o', 'co2'],
      ledger: [
        { el: 'Na', before: 1, after: 1 }, { el: 'H', before: 5, after: 5 },
        { el: 'C', before: 3, after: 3 }, { el: 'O', before: 5, after: 5 }
      ]
    },
    {
      id: 'peroxide',
      index: '02',
      title: '过氧化氢分解',
      cardTitle: '过氧化氢分解',
      stageTitle: '伤口上的小气泡',
      cardCategory: '急救 · 分解',
      cardFormula: '2H₂O₂ → 2H₂O + O₂↑',
      type: '分解反应',
      energy: '放热反应',
      energyNote: '放热 · 催化剂加速',
      accent: '#7fe8e1',
      accent2: '#6d91ff',
      glow: '77, 207, 215',
      condition: 'MnO₂',
      equationFoot: 'MnO₂ 催化 · 水溶液',
      duration: 5200,
      primaryAction: '加入 MnO₂',
      stageActionHint: '二氧化锰催化分解',
      equation: {
        left: ['2H<sub>2</sub>O<sub>2</sub>'],
        arrow: 'MnO₂',
        right: ['2H<sub>2</sub>O', 'O<sub>2</sub>↑']
      },
      eqText: '2H₂O₂ —MnO₂→ 2H₂O + O₂↑',
      lead: '过氧化氢在催化剂帮助下，分解成水和氧气。',
      observation: '无色液体中不断冒出小气泡；把带火星的木条伸入试管，木条重新燃烧起来。',
      lifeTitle: '医用双氧水，为什么“起泡”？',
      lifeText: '伤口处的过氧化氢酶等会加速 H₂O₂ 分解，释放出的氧气形成细密气泡。医用消毒常用约 3% 的稀溶液，高浓度会灼伤皮肤。',
      dailyIcon: 'bottle',
      why: 'MnO₂ 提供活化能更低的反应路径，加快分解；它自身在反应前后的质量和化学性质不变，是催化剂。',
      rigor: '方程中写在箭头上的 MnO₂ 表示催化条件，不是反应物或生成物。带火星木条复燃只能说明生成的气体支持燃烧，结合元素守恒可判断为 O₂；本动画不展示具体的催化基元步骤。',
      bonus: {
        mode: 'splint', label: '检验氧气', activeLabel: '检验氧气',
        toastTitle: '带火星的木条复燃了！',
        toastText: '氧气支持燃烧，这是检验 O₂ 的常用方法。注意：复燃是检验现象，不是产生氧气的原因。',
        canvasLabel: '带火星木条复燃 · O₂ 支持燃烧'
      },
      reactants: ['h2o2', 'h2o2'],
      products: ['h2o', 'h2o', 'o2'],
      ledger: [
        { el: 'H', before: 4, after: 4 }, { el: 'O', before: 4, after: 4 }
      ]
    },
    {
      id: 'magnesium',
      index: '03',
      title: '镁条燃烧',
      cardTitle: '镁条燃烧',
      stageTitle: '一束耀眼的白光',
      cardCategory: '烟花 · 化合',
      cardFormula: '2Mg + O₂ → 2MgO',
      type: '化合反应',
      energy: '剧烈放热',
      energyNote: '放热 · 发光',
      accent: '#e2ff6b',
      accent2: '#ffb55d',
      glow: '208, 232, 102',
      condition: '点燃',
      equationFoot: '点燃 · 剧烈放热',
      duration: 4700,
      primaryAction: '点燃镁条',
      stageActionHint: '镁在氧气中燃烧',
      equation: {
        left: ['2Mg', 'O<sub>2</sub>'],
        arrow: '点燃',
        right: ['2MgO']
      },
      eqText: '2Mg + O₂ —点燃→ 2MgO',
      lead: '镁夺走氧，放出大量光和热，留下白色的氧化镁。',
      observation: '镁条剧烈燃烧，发出耀眼的白光，放出大量热，生成白色固体。',
      lifeTitle: '烟花与照明弹的“高光”',
      lifeText: '镁粉和镁铝合金常用于烟花、照明弹，燃烧时放出耀眼的白光。强光会伤眼，绝不可直视。',
      dailyIcon: 'spark',
      why: '镁原子失去电子，氧分子中的 O=O 键断开，形成由 Mg²⁺ 与 O²⁻ 构成的 MgO（离子晶体）。',
      rigor: 'MgO 是离子晶体，动画用虚线 Mg—O 简化示意。镁在空气中还会与 N₂ 反应生成少量 Mg₃N₂；高温下甚至能在 CO₂ 中继续燃烧：2Mg + CO₂ → 2MgO + C。因此镁火不能用水或 CO₂ 灭火器扑救。',
      bonus: {
        mode: 'co2', label: '试试 CO₂ 灭火？', activeLabel: '试试 CO₂ 灭火？',
        toastTitle: 'CO₂ 灭火器对镁火无效！',
        toastText: '镁能在 CO₂ 中继续燃烧：2Mg + CO₂ → 2MgO + C。镁火需用专用 D 类灭火剂或干燥沙土覆盖。',
        canvasLabel: '镁 + CO₂ → MgO + C · 继续燃烧'
      },
      reactants: ['mg_atom', 'mg_atom', 'o2'],
      products: ['mgo', 'mgo'],
      ledger: [
        { el: 'Mg', before: 2, after: 2 }, { el: 'O', before: 2, after: 2 }
      ]
    },
    {
      id: 'copper',
      index: '04',
      title: '铁与硫酸铜',
      cardTitle: '铁钉换“铜衣”',
      stageTitle: '铁钉换上了铜衣',
      cardCategory: '炼铜 · 置换',
      cardFormula: 'Fe + CuSO₄ → FeSO₄ + Cu',
      type: '置换反应',
      energy: '放热 · 氧化还原',
      energyNote: '放热 · 电子转移',
      accent: '#86abff',
      accent2: '#ffa06b',
      glow: '97, 143, 241',
      condition: '水溶液',
      equationFoot: 'CuSO₄ 溶液 · 置换反应',
      duration: 5600,
      primaryAction: '浸入铁钉',
      stageActionHint: '铁与硫酸铜溶液接触',
      equation: {
        left: ['Fe', 'CuSO<sub>4</sub>'],
        arrow: '浸入',
        right: ['FeSO<sub>4</sub>', 'Cu']
      },
      eqText: 'Fe + CuSO₄ → FeSO₄ + Cu',
      lead: '铁原子把两个电子交给铜离子，自己变成 Fe²⁺，铜离子变成铜原子。',
      observation: '银白色铁钉表面很快覆盖一层红色固体；蓝色溶液逐渐变浅，最终呈浅绿色。',
      lifeTitle: '“湿法炼铜”的古老智慧',
      lifeText: '我国古代利用铁与铜盐溶液反应得到铜，有“曾青得铁则化为铜”的记载。今天，类似的置换反应仍用于回收溶液中的铜等金属。',
      dailyIcon: 'copper',
      why: '每个 Fe 原子失去 2 个电子变成 Fe²⁺，每个 Cu²⁺ 得到 2 个电子变成 Cu 原子。SO₄²⁻ 全程没有变化，是旁观离子。',
      rigor: 'CuSO₄ 溶液因 Cu²⁺ 水解而显弱酸性，长时间接触可能伴随少量析氢等副反应，方程按主要反应书写。动画把溶液中的 Cu²⁺、SO₄²⁻ 分开画出，为便于比较，仍沿用 CuSO₄ 与 FeSO₄ 的总方程。含铜废液不能直接倒入下水道。',
      bonus: {
        mode: 'spectator', toggle: true, label: '旁观者 SO₄²⁻', activeLabel: '隐藏旁观离子', onTitle: 'SO₄²⁻ 只是旁观者', onText: '反应前是 SO₄²⁻，反应后还是 SO₄²⁻；它没有参与电子转移。', offTitle: '回到主反应', offText: 'Fe + Cu²⁺ → Fe²⁺ + Cu，SO₄²⁻ 依然在溶液里。', canvasLabel: 'SO₄²⁻ 没有参与反应 · 旁观离子'
      },
      reactants: ['fe', 'cu2', 'sulfate'],
      products: ['fe2', 'sulfate', 'cu'],
      ledger: [
        { el: 'Fe', before: 1, after: 1 }, { el: 'Cu', before: 1, after: 1 },
        { el: 'S', before: 1, after: 1 }, { el: 'O', before: 4, after: 4 }
      ]
    },
    {
      id: 'methane',
      index: '05',
      title: '甲烷燃烧',
      cardTitle: '甲烷燃烧',
      stageTitle: '灶台边的蓝色火焰',
      cardCategory: '燃气 · 氧化',
      cardFormula: 'CH₄ + 2O₂ → CO₂ + 2H₂O',
      type: '氧化反应（燃烧）',
      energy: '放热反应',
      energyNote: '放热 · 需点燃',
      accent: '#75b8ff',
      accent2: '#ffd36a',
      glow: '76, 147, 248',
      condition: '点燃',
      equationFoot: '点燃 · 充分供氧',
      duration: 5300,
      primaryAction: '点燃燃气灶',
      stageActionHint: '甲烷在氧气中充分燃烧',
      equation: {
        left: ['CH<sub>4</sub>', '2O<sub>2</sub>'],
        arrow: '点燃',
        right: ['CO<sub>2</sub>', '2H<sub>2</sub>O']
      },
      eqText: 'CH₄ + 2O₂ —点燃→ CO₂ + 2H₂O',
      lead: '甲烷里的碳变成二氧化碳，氢变成水，化学能变成热与光。',
      observation: '安静燃烧，产生淡蓝色火焰并放热；在火焰上方罩干燥烧杯，内壁出现水雾；通入澄清石灰水，石灰水变浑浊。',
      lifeTitle: '灶台与热水器里的甲烷',
      lifeText: '天然气的主要成分是甲烷（通常约占 85%–95%，随产地而异）。蓝色火焰通常表示供氧较充分、燃烧较完全。',
      dailyIcon: 'flame',
      why: 'CH₄ 中的 C—H 键断开，碳被氧化成 CO₂，氢被氧化成 H₂O；反应放出大量热。',
      rigor: '甲烷本身无色无味，家用天然气会添加微量有臭味的硫醇作泄漏警示剂。氧气不足时可能生成 CO 或炭黑（例如 2CH₄ + 3O₂ → 2CO + 4H₂O），所以燃气设备必须保持通风并定期检修。',
      bonus: {
        mode: 'lean', toggle: true, label: '关小通风口（缺氧）', activeLabel: '恢复充分供氧',
        onTitle: '缺氧燃烧很危险',
        onText: '氧气不足时火焰变黄、冒黑烟，可能生成有毒的一氧化碳和炭黑。真实场景中务必保持通风！',
        offTitle: '恢复充分供氧',
        offText: '火焰重回淡蓝色，主要产物是 CO₂ 和 H₂O。',
        canvasLabel: '缺氧燃烧 · 可能生成 CO 和炭黑'
      },
      reactants: ['ch4', 'o2', 'o2'],
      products: ['co2', 'h2o', 'h2o'],
      ledger: [
        { el: 'C', before: 1, after: 1 }, { el: 'H', before: 4, after: 4 },
        { el: 'O', before: 4, after: 4 }
      ]
    },
    {
      id: 'electrolysis',
      index: '06',
      title: '电解水',
      cardTitle: '电解水',
      stageTitle: '给水通上电',
      cardCategory: '氢能 · 分解',
      cardFormula: '2H₂O → 2H₂↑ + O₂↑',
      type: '分解反应',
      energy: '电能驱动',
      energyNote: '吸热 · 电能驱动',
      accent: '#7fe6d1',
      accent2: '#cdf36a',
      glow: '73, 207, 190',
      condition: '通电',
      equationFoot: '直流电 · 加入少量 Na₂SO₄',
      duration: 5300,
      primaryAction: '接通电源',
      stageActionHint: '水在直流电作用下分解',
      equation: {
        left: ['2H<sub>2</sub>O'],
        arrow: '通电',
        right: ['2H<sub>2</sub>↑', 'O<sub>2</sub>↑']
      },
      eqText: '2H₂O —通电→ 2H₂↑ + O₂↑',
      lead: '通电后，水分子拆开；氢原子两两成组，氧原子也两两成组。',
      observation: '两个电极表面都冒出气泡。与负极相连的试管内气体体积约为正极的 2 倍；氢气可燃烧，氧气能使带火星木条复燃。',
      lifeTitle: '水，也能变成燃料',
      lifeText: '用风电、光伏等可再生能源发出的电电解水，可制得“绿氢”。氢气燃烧只生成水，可用于燃料电池或工业原料。',
      dailyIcon: 'energy',
      why: '通电使水分子分解：O—H 键断开，氢原子两两结合成 H₂，氧原子两两结合成 O₂。负极（阴极）生成 H₂，正极（阳极）生成 O₂。口诀：正氧负氢，氢二氧一。',
      rigor: '纯水导电性很弱，实验常加入少量 Na₂SO₄ 等增强导电性；不宜加入 NaCl，否则阳极可能生成 Cl₂ 等。收集到的氢气必须验纯后再点燃。气泡体积比是理想化的 2:1，实际会受气体溶解性等因素影响。',
      bonus: {
        mode: 'ignite', label: '收集并检验 H₂', activeLabel: '收集并检验 H₂',
        toastTitle: '淡蓝色火焰，发出“噗”的一声',
        toastText: '氢气在空气中燃烧生成水：2H₂ + O₂ —点燃→ 2H₂O。注意：不纯的氢气点燃可能发生爆鸣，必须先验纯！',
        canvasLabel: 'H₂ 验纯后点燃 · 淡蓝色火焰'
      },
      reactants: ['h2o', 'h2o'],
      products: ['h2', 'h2', 'o2'],
      ledger: [
        { el: 'H', before: 4, after: 4 }, { el: 'O', before: 2, after: 2 }
      ]
    }
  ];

  REACTIONS.forEach(function (r) {
    r.atomTotal = r.ledger.reduce(function (sum, row) { return sum + row.before; }, 0);
    r.progressSteps = ['准备反应物', '旧键断裂', '原子重排', '新键形成', '观察完成'];
  });

  window.ReactData = { ELEMENTS: ELEMENTS, MOLECULES: MOLECULES, REACTIONS: REACTIONS };
})();
