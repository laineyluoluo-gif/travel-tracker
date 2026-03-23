// ===== 家庭旅行记录 - 数据层 =====

// Supabase 配置
const SUPABASE_URL = 'https://fajgotouzfgrtjecthlt.supabase.co';
const SUPABASE_KEY = 'sb_publishable_VIn0mV3Hl0n_7A6YgJgn2Q_IiyQwsQB';

let supabaseClient = null;
let dbReady = false;

// 初始化 Supabase
async function initSupabase() {
  try {
    if (typeof supabase !== 'undefined' && supabase.createClient) {
      supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
      // 测试连接
      const { error } = await supabaseClient.from('trips').select('id', { count: 'exact', head: true });
      if (error) throw error;
      dbReady = true;
      console.log('✅ Supabase 云端数据库已连接');
      return true;
    }
  } catch (e) {
    console.warn('⚠️ Supabase 连接失败，使用本地存储:', e.message);
    dbReady = false;
    return false;
  }
  dbReady = false;
  return false;
}

// 城市坐标映射（用于地图标记）
const CITY_COORDS = {
  '北京': [116.40, 39.90], '上海': [121.47, 31.23], '广州': [113.26, 23.13],
  '深圳': [114.07, 22.62], '成都': [104.07, 30.67], '重庆': [106.55, 29.56],
  '杭州': [120.15, 30.28], '西安': [108.94, 34.26], '武汉': [114.30, 30.59],
  '南京': [118.78, 32.06], '厦门': [118.10, 24.46], '长沙': [112.94, 28.23],
  '青岛': [120.38, 36.07], '大连': [121.61, 38.91], '昆明': [102.83, 25.02],
  '桂林': [110.29, 25.27], '三亚': [109.51, 18.25], '丽江': [100.23, 26.87],
  '拉萨': [91.17, 29.65], '哈尔滨': [126.63, 45.75], '苏州': [120.62, 31.30],
  '黄山': [118.17, 30.13], '张家界': [110.48, 29.12], '九寨沟': [103.92, 33.26],
  '洛阳': [112.45, 34.62], '敦煌': [94.66, 40.14], '呼和浩特': [111.75, 40.84],
  '东京': [139.69, 35.69], '大阪': [135.50, 34.69], '京都': [135.77, 35.01],
  '首尔': [126.98, 37.57], '曼谷': [100.50, 13.75], '新加坡': [103.82, 1.35],
  '巴黎': [2.35, 48.86], '伦敦': [-0.12, 51.51], '罗马': [12.50, 41.90],
  '纽约': [-74.00, 40.71], '洛杉矶': [-118.24, 34.05], '悉尼': [151.21, -33.87],
  '马尔代夫': [73.51, 4.17], '巴厘岛': [115.09, -8.34], '清迈': [98.98, 18.79],
  '香港': [114.17, 22.32], '澳门': [113.54, 22.20], '台北': [121.52, 25.05],
  '高雄': [120.31, 22.62], '青岛': [120.38, 36.07], '无锡': [120.31, 31.49],
  '扬州': [119.42, 32.39], '舟山': [122.11, 30.02], '莫干山': [119.88, 30.62],
  '庐山': [115.98, 29.56], '泰山': [117.10, 36.25], '峨眉山': [103.48, 29.60],
  '武夷山': [118.03, 27.76], '千岛湖': [119.03, 29.60], '洱海': [100.19, 25.81],
  '鼓浪屿': [118.07, 24.45], '乌镇': [120.49, 30.74],
};

// 默认示例数据
const DEFAULT_DATA = {
  members: [],
  trips: []
};

// 云端数据缓存（避免重复请求）
let cloudDataCache = null;
let cloudDataCacheTime = 0;
const CACHE_DURATION = 5000; // 5秒缓存

// 获取存储数据（云端优先）
async function loadData() {
  try {
    // 先尝试从云端加载
    if (dbReady && supabaseClient) {
      // 检查缓存
      if (cloudDataCache && Date.now() - cloudDataCacheTime < CACHE_DURATION) {
        return JSON.parse(JSON.stringify(cloudDataCache));
      }

      const { data: membersData, error: mErr } = await supabaseClient.from('members').select('*').order('created_at');
      if (!mErr && membersData) {
        const members = membersData.map(m => m.name);

        const { data: tripsData, error: tErr } = await supabaseClient.from('trips').select('*').order('start_date', { ascending: false });
        if (!tErr && tripsData) {
          // 获取每日活动
          const tripIds = tripsData.map(t => t.id);
          let activitiesMap = {};
          if (tripIds.length > 0) {
            const { data: activities } = await supabaseClient.from('trip_activities').select('*').in('trip_id', tripIds);
            if (activities) {
              activities.forEach(a => {
                if (!activitiesMap[a.trip_id]) activitiesMap[a.trip_id] = [];
                activitiesMap[a.trip_id].push(a);
              });
            }
          }

          const trips = tripsData.map(t => ({
            id: t.id,
            destination: t.destination,
            startDate: t.start_date,
            endDate: t.end_date,
            members: t.members || [],
            totalBudget: t.total_budget || 0,
            totalExpense: t.total_expense || 0,
            notes: t.notes || '',
            status: t.status || 'completed',
            days: (activitiesMap[t.id] || []).reduce((acc, a) => {
              let day = acc.find(d => d.date === a.day_date);
              if (!day) {
                day = { date: a.day_date, activities: [] };
                acc.push(day);
              }
              day.activities.push({
                id: a.id,
                type: a.type || 'scenic',
                name: a.name || '',
                rating: a.rating || 4,
                review: a.review || '',
                expense: a.expense || 0,
                time: a.time || '09:00'
              });
              return acc;
            }, [])
          }));

          const result = { members, trips };
          cloudDataCache = result;
          cloudDataCacheTime = Date.now();
          return JSON.parse(JSON.stringify(result));
        }
      }
    }
  } catch (e) {
    console.warn('云端加载失败，回退到本地:', e.message);
  }

  // 回退到本地存储
  try {
    const stored = localStorage.getItem('familyTravelData');
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (e) {
    console.error('本地加载失败:', e);
  }
  return JSON.parse(JSON.stringify(DEFAULT_DATA));
}

// 保存数据（云端+本地）
async function saveData(data) {
  // 同步保存到本地（立即）
  try {
    localStorage.setItem('familyTravelData', JSON.stringify(data));
  } catch (e) {
    console.error('本地保存失败:', e);
  }

  // 异步保存到云端
  if (dbReady && supabaseClient) {
    try {
      cloudDataCache = null; // 清除缓存
      cloudDataCacheTime = 0;

      // 同步成员
      const { data: existingMembers } = await supabaseClient.from('members').select('*');
      const existingNames = (existingMembers || []).map(m => m.name);

      // 添加新成员
      for (const name of data.members) {
        if (!existingNames.includes(name)) {
          await supabaseClient.from('members').insert([{ name }]);
        }
      }
      // 删除移除的成员
      for (const em of existingMembers || []) {
        if (!data.members.includes(em.name)) {
          await supabaseClient.from('members').delete().eq('id', em.id);
        }
      }

      // 同步旅行记录
      const { data: existingTrips } = await supabaseClient.from('trips').select('id');
      const existingTripIds = (existingTrips || []).map(t => t.id);

      for (const trip of data.trips) {
        const { data: existing } = await supabaseClient.from('trips').select('id').eq('id', trip.id);
        const tripData = {
          id: trip.id,
          destination: trip.destination,
          start_date: trip.startDate,
          end_date: trip.endDate,
          members: trip.members,
          total_budget: trip.totalBudget || 0,
          total_expense: trip.totalExpense || 0,
          notes: trip.notes || '',
          status: trip.status || 'completed'
        };

        if (existing && existing.length > 0) {
          await supabaseClient.from('trips').update(tripData).eq('id', trip.id);
        } else {
          await supabaseClient.from('trips').insert([tripData]);
        }

        // 同步活动数据
        await supabaseClient.from('trip_activities').delete().eq('trip_id', trip.id);
        const activities = [];
        for (const day of (trip.days || [])) {
          for (const act of (day.activities || [])) {
            activities.push({
              trip_id: trip.id,
              id: act.id,
              day_date: day.date,
              type: act.type || 'scenic',
              name: act.name || '',
              rating: act.rating || 4,
              review: act.review || '',
              expense: act.expense || 0,
              time: act.time || '09:00'
            });
          }
        }
        if (activities.length > 0) {
          // 分批插入，避免超出限制
          for (let i = 0; i < activities.length; i += 100) {
            await supabaseClient.from('trip_activities').insert(activities.slice(i, i + 100));
          }
        }
      }

      // 删除已移除的旅行
      for (const etId of existingTripIds) {
        if (!data.trips.find(t => t.id === etId)) {
          await supabaseClient.from('trip_activities').delete().eq('trip_id', etId);
          await supabaseClient.from('trips').delete().eq('id', etId);
        }
      }

      console.log('✅ 数据已同步到云端');
    } catch (e) {
      console.error('云端保存失败:', e);
    }
  }

  return true;
}

// 重置数据
async function resetData() {
  localStorage.removeItem('familyTravelData');
  cloudDataCache = null;
  cloudDataCacheTime = 0;

  if (dbReady && supabaseClient) {
    try {
      await supabaseClient.from('trip_activities').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      await supabaseClient.from('trips').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      await supabaseClient.from('members').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    } catch (e) {
      console.error('云端重置失败:', e);
    }
  }

  return loadData();
}

// 生成唯一ID
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

// 获取城市坐标
function getCityCoord(city) {
  if (CITY_COORDS[city]) return CITY_COORDS[city];
  // 对于未知城市，在中国范围内随机生成一个坐标
  return [100 + Math.random() * 25, 20 + Math.random() * 20];
}

// 获取月份名称
function getMonthName(month) {
  return ['一月','二月','三月','四月','五月','六月','七月','八月','九月','十月','十一月','十二月'][month];
}

// 日期格式化
function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

// 计算天数
function calcDays(start, end) {
  const s = new Date(start), e = new Date(end);
  return Math.ceil((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

// 生成示例旅行数据
function generateSampleTrips(members) {
  const samples = [];
  if (members.length === 0) return samples;
  const allMembers = [...members];
  const someMembers = members.slice(0, Math.min(3, members.length));

  samples.push({
    id: genId(),
    destination: '杭州',
    startDate: '2025-03-15',
    endDate: '2025-03-18',
    members: someMembers,
    totalBudget: 6000,
    totalExpense: 5300,
    coverImage: '',
    notes: '春游西湖，赏龙井茶园',
    status: 'completed',
    days: [
      {
        date: '2025-03-15',
        activities: [
          { id: genId(), type: 'scenic', name: '西湖', rating: 5, review: '春天的西湖太美了，柳树刚发芽，桃红柳绿', expense: 0, time: '09:00' },
          { id: genId(), type: 'restaurant', name: '楼外楼', rating: 4, review: '西湖醋鱼很有名，价格偏贵但值得体验', expense: 380, time: '12:00' },
          { id: genId(), type: 'scenic', name: '灵隐寺', rating: 4.5, review: '千年古刹，环境清幽', expense: 150, time: '14:30' }
        ]
      },
      {
        date: '2025-03-16',
        activities: [
          { id: genId(), type: 'scenic', name: '龙井茶园', rating: 4.5, review: '可以体验采茶，买到了正宗明前龙井', expense: 300, time: '09:00' },
          { id: genId(), type: 'restaurant', name: '外婆家', rating: 4, review: '性价比很高，菜量足', expense: 220, time: '18:00' }
        ]
      }
    ]
  });

  samples.push({
    id: genId(),
    destination: '三亚',
    startDate: '2025-07-10',
    endDate: '2025-07-15',
    members: allMembers,
    totalBudget: 25000,
    totalExpense: 22800,
    coverImage: '',
    notes: '全家海滨度假',
    status: 'completed',
    days: [
      {
        date: '2025-07-10',
        activities: [
          { id: genId(), type: 'scenic', name: '亚龙湾', rating: 5, review: '沙滩细腻，海水湛蓝，度假胜地', expense: 0, time: '10:00' },
          { id: genId(), type: 'restaurant', name: '第一市场海鲜', rating: 4.5, review: '海鲜新鲜，价格实惠，推荐龙虾和和乐蟹', expense: 580, time: '18:00' }
        ]
      },
      {
        date: '2025-07-12',
        activities: [
          { id: genId(), type: 'scenic', name: '蜈支洲岛', rating: 4.5, review: '水上项目丰富，珊瑚礁很美', expense: 2400, time: '08:30' },
          { id: genId(), type: 'scenic', name: '天涯海角', rating: 3.5, review: '标志性景点，拍照打卡', expense: 200, time: '15:00' }
        ]
      }
    ]
  });

  samples.push({
    id: genId(),
    destination: '成都',
    startDate: '2025-10-01',
    endDate: '2025-10-05',
    members: someMembers,
    totalBudget: 10000,
    totalExpense: 8800,
    coverImage: '',
    notes: '国庆成都美食之旅',
    status: 'completed',
    days: [
      {
        date: '2025-10-01',
        activities: [
          { id: genId(), type: 'scenic', name: '宽窄巷子', rating: 4, review: '很有成都特色，小吃很多', expense: 0, time: '10:00' },
          { id: genId(), type: 'restaurant', name: '蜀大侠火锅', rating: 5, review: '火锅太好吃了，正宗川味', expense: 320, time: '18:00' }
        ]
      },
      {
        date: '2025-10-03',
        activities: [
          { id: genId(), type: 'scenic', name: '大熊猫繁育研究基地', rating: 5, review: '看到了花花！太可爱了', expense: 55, time: '07:30' },
          { id: genId(), type: 'scenic', name: '都江堰', rating: 4.5, review: '千年水利奇迹，令人叹为观止', expense: 180, time: '14:00' }
        ]
      }
    ]
  });

  return samples;
}
