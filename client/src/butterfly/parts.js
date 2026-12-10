export const PARTS = [
  { id:'front-bumper', name:'Бампер передний', aliases:['бампер передний'], image:'front-bumper-main.png', columns:20, rows:15 },
  { id:'side-left', name:'Боковина L', aliases:['боковина l','боковина лв','боковина левая'], image:'side-left-main.png', columns:20, rows:20 },
  { id:'side-right', name:'Боковина R', aliases:['боковина r','боковина пр','боковина правая'], image:'side-right-main.png', columns:20, rows:15 },
  { id:'front-fender-left', name:'Крыло переднее L', aliases:['крыло пер лв','крыло переднее лв','крыло переднее l'], image:'front-fender-left-main.png', columns:10, rows:10 },
  { id:'front-fender-right', name:'Крыло переднее R', aliases:['крыло пер пр','крыло переднее пр','крыло переднее r'], image:'front-fender-right-main.png', columns:10, rows:10 },
  { id:'front-door-left', name:'Дверь FL', aliases:['дверь fl','дверь пер лв','дверь передняя левая'], image:'front-door-left-main.png', columns:10, rows:13 },
  { id:'front-door-right', name:'Дверь FR', aliases:['дверь fr','дверь пер пр','дверь передняя правая'], image:'front-door-right-main.png', columns:10, rows:13 },
  { id:'rear-door-left', name:'Дверь RL', aliases:['дверь rl','дверь задн лв','дверь задняя левая'], image:'rear-door-left-main.png', columns:10, rows:13 },
  { id:'rear-door-right', name:'Дверь RR', aliases:['дверь rr','дверь задн пр','дверь задняя правая'], image:'rear-door-right-main.png', columns:10, rows:13 },
  { id:'hood', name:'Капот', aliases:['капот'], image:'hood-main.png', columns:15, rows:10 },
  { id:'roof', name:'Крыша', aliases:['крыша'], image:'roof-main.png', columns:10, rows:15 },
  {
    id:'trunk-lid', name:'Крышка багажника',
    aliases:['крышка багажника','крышка багажника - боковина кузова'],
    image:'trunk-lid-main.png', columns:15, rows:10,
    models:['JELAND J6','ESTEO MX','TENET A8','JELAND J7']
  },
  {
    id:'rear-hatch', name:'Дверь багажника',
    aliases:['дверь багажника','дв баг'],
    image:'rear-hatch-main.png', columns:15, rows:10,
    models:['JELAND J8']
  },
];

const layouts = {
  "TENET A8": {
    "side-left": [10,20,"Боковина L"],
    "side-right": [10,20,"Боковина R"],
    "front-door-left": [9,9,"Дверь FL"],
    "front-door-right": [9,9,"Дверь FR"],
    "rear-door-left": [9,9,"Дверь RL"],
    "rear-door-right": [9,9,"Дверь RR"],
    "hood": [9,9,"Капот"],
    "front-fender-left": [9,9,"Крыло L"],
    "front-fender-right": [9,9,"Крыло R"],
    "roof": [10,15,"Крыша"],
    "trunk-lid": [15,10,"Крышка багажника - Боковина кузова"],
    "front-bumper": [20,15,"бампер передний"]
  },
  "ESTEO MX": {
    "side-left": [15,10,"Боковина ЛВ"],
    "side-right": [15,10,"Боковина ПР"],
    "hood": [12,12,"Капот"],
    "front-fender-left": [10,10,"Крыло пер ЛВ"],
    "front-fender-right": [10,10,"Крыло пер ПР"],
    "roof": [12,15,"Крыша"],
    "trunk-lid": [12,12,"Крышка багажника - Боковина кузова"],
    "front-bumper": [20,15,"бампер передний"],
    "rear-door-left": [12,10,"дверь задн ЛВ"],
    "rear-door-right": [12,12,"дверь задн ПР"],
    "front-door-left": [10,10,"дверь пер ЛВ"],
    "front-door-right": [12,12,"дверь пер ПР"]
  },
  "JELAND J7": {
    "front-bumper": [20,15,"бампера"],
    "side-left": [15,10,"Боковина ЛВ"],
    "side-right": [15,10,"Боковина ПР"],
    "front-fender-left": [10,10,"крыло пер лв"],
    "front-fender-right": [10,10,"крыло пер пр"],
    "front-door-left": [13,10,"дверь пер лв"],
    "front-door-right": [10,15,"дверь пер пр"],
    "rear-door-left": [13,10,"дв зад леа"],
    "rear-door-right": [9,9,"дв зд прав"],
    "hood": [10,13,"капот"],
    "roof": [12,20,"крыша"],
    "trunk-lid": [12,10,"Крыша Caravan - Боковина кузова"]
  },
  "JELAND J8": {
    "front-bumper": [20,15,"бампера"],
    "side-left": [20,10,"Боковина ЛВ"],
    "side-right": [20,10,"Боковина ПР"],
    "front-fender-left": [10,10,"кр пер лв"],
    "front-fender-right": [10,10,"кр пер пр"],
    "front-door-left": [15,10,"дв пер лв"],
    "front-door-right": [15,10,"дв пер пр"],
    "rear-door-left": [15,10,"дв зад лв"],
    "rear-door-right": [15,10,"де зад пр"],
    "hood": [20,15,"капот"],
    "roof": [15,20,"крыша"],
    "rear-hatch": [15,10,"дв баг"]
  }
};

export const MODELS = ['JELAND J6', ...Object.keys(layouts), 'TENET A8']
  .filter((model, index, all) => all.indexOf(model) === index);

export function modelParts(model) {
  return PARTS
    .filter(base => !base.models || base.models.includes(model))
    .map(base => {
      const [columns,rows,alias] = layouts[model]?.[base.id] || [base.columns,base.rows,base.name];
      return {
        ...base,
        model,
        columns,
        rows,
        baseId:base.id,
        id:model+'/'+base.id,
        aliases:[...base.aliases,alias],
        image:'/butterfly/'+model.toLowerCase().replace(/\s+/g,'-')+'/'+base.image
      };
    });
}