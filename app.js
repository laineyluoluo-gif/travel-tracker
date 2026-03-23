// ===== 家庭旅行记录 - Vue 应用主逻辑 =====

const { createApp, ref, reactive, computed, watch, onMounted, nextTick } = Vue;

// 成员颜色映射
const MEMBER_COLORS = [
  '#2d8a6e', '#4a90d9', '#e74c3c', '#f39c12', '#9b59b6',
  '#1abc9c', '#e91e63', '#00bcd4', '#ff5722', '#607d8b'
];

const app = createApp({
  setup() {
    // ===== 状态 =====
    const initialized = ref(false);
    const currentYear = ref(new Date().getFullYear());
    const currentTab = ref('dashboard');
    const members = ref([]);
    const trips = ref([]);
    const memberNames = ref(['', '', '', '', '']);
    const selectedMember = ref(null);
    const selectedMonth = ref(null);
    const toast = ref(null);

    // 筛选状态
    const filterMember = ref('');
    const filterMonth = ref('');
    const searchKeyword = ref('');

    // 模态框状态
    const showTripModal = ref(false);
    const showPlanModal = ref(false);
    const showDetailModal = ref(false);
    const editingTrip = ref(null);
    const viewingTrip = ref(null);

    // 新建旅行表单
    const tripForm = reactive({
      destination: '',
      startDate: '',
      endDate: '',
      members: [],
      totalBudget: 0,
      totalExpense: 0,
      notes: '',
      status: 'completed',
      days: []
    });

    // ===== 计算属性 =====

    // 过滤后的旅行
    const filteredTrips = computed(() => {
      let result = trips.value.filter(t => {
        const year = new Date(t.startDate).getFullYear();
        if (year !== currentYear.value) return false;
        if (filterMember.value && !t.members.includes(filterMember.value)) return false;
        if (filterMonth.value) {
          const month = new Date(t.startDate).getMonth() + 1;
          if (month !== parseInt(filterMonth.value)) return false;
        }
        if (searchKeyword.value) {
          const kw = searchKeyword.value.toLowerCase();
          return t.destination.toLowerCase().includes(kw) ||
                 t.notes?.toLowerCase().includes(kw);
        }
        return true;
      });
      return result.sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
    });

    // 年度统计
    const yearStats = computed(() => {
      const yearTrips = trips.value.filter(t => new Date(t.startDate).getFullYear() === currentYear.value);
      const totalExpense = yearTrips.reduce((sum, t) => sum + (t.totalExpense || 0), 0);
      const cities = [...new Set(yearTrips.map(t => t.destination))];
      const avgRating = yearTrips.length > 0 ?
        (yearTrips.reduce((sum, t) => {
          const ratings = t.days?.flatMap(d => d.activities.map(a => a.rating || 0)) || [];
          return sum + (ratings.length > 0 ? ratings.reduce((s, r) => s + r, 0) / ratings.length : 0);
        }, 0) / yearTrips.length).toFixed(1) : 0;
      return {
        tripCount: yearTrips.length,
        totalExpense,
        cityCount: cities.length,
        avgRating: parseFloat(avgRating)
      };
    });

    // 月度数据
    const monthlyData = computed(() => {
      const data = Array(12).fill(0);
      trips.value
        .filter(t => new Date(t.startDate).getFullYear() === currentYear.value)
        .forEach(t => {
          const month = new Date(t.startDate).getMonth();
          data[month]++;
        });
      return data;
    });

    // 成员统计数据
    const memberStats = computed(() => {
      return members.value.map((m, i) => {
        const memberTrips = trips.value.filter(t =>
          t.members.includes(m) && new Date(t.startDate).getFullYear() === currentYear.value
        );
        const expense = memberTrips.reduce((sum, t) => sum + (t.totalExpense || 0), 0);
        const cities = [...new Set(memberTrips.map(t => t.destination))];
        return {
          name: m,
          color: MEMBER_COLORS[i % MEMBER_COLORS.length],
          tripCount: memberTrips.length,
          totalExpense: expense,
          cityCount: cities.length
        };
      });
    });

    // 地图数据
    const mapData = computed(() => {
      const yearTrips = trips.value.filter(t => new Date(t.startDate).getFullYear() === currentYear.value);
      const cityMap = {};
      yearTrips.forEach(t => {
        if (!cityMap[t.destination]) {
          cityMap[t.destination] = { count: 0, members: new Set(), trips: [] };
        }
        cityMap[t.destination].count++;
        t.members.forEach(m => cityMap[t.destination].members.add(m));
        cityMap[t.destination].trips.push(t);
      });

      return Object.entries(cityMap).map(([city, info]) => {
        const coord = getCityCoord(city);
        return {
          name: city,
          value: coord.concat(info.count),
          members: [...info.members],
          tripCount: info.count
        };
      });
    });

    // 成员旅行分布（用于日历热力图）
    const memberTravelMap = computed(() => {
      const map = {};
      members.value.forEach((m, i) => {
        map[m] = Array(12).fill(0);
      });
      trips.value
        .filter(t => new Date(t.startDate).getFullYear() === currentYear.value)
        .forEach(t => {
          const month = new Date(t.startDate).getMonth();
          t.members.forEach(m => {
            if (map[m]) map[m][month]++;
          });
        });
      return map;
    });

    // ===== 方法 =====

    // 初始化
    async function initApp() {
      // 先初始化 Supabase
      await initSupabase();
      const data = await loadData();
      members.value = data.members;
      trips.value = data.trips;
      if (members.value.length > 0) {
        memberNames.value = [...members.value, ...Array(5 - members.value.length).fill('')].slice(0, 5);
        initialized.value = true;
      }
    }

    // 保存成员
    async function saveMembers() {
      const validNames = memberNames.value.filter(n => n.trim());
      if (validNames.length === 0) {
        showToast('请至少输入一位成员名字', true);
        return;
      }
      if (validNames.length !== [...new Set(validNames)].length) {
        showToast('成员名字不能重复', true);
        return;
      }
      members.value = validNames;
      if (trips.value.length === 0) {
        trips.value = generateSampleTrips(members.value);
      }
      await saveData({ members: members.value, trips: trips.value });
      initialized.value = true;
      showToast('设置完成，开始记录家庭旅行吧！');
    }

    // 重置数据
    function resetAllData() {
      if (confirm('确定要重置所有数据吗？此操作不可恢复。')) {
        const data = resetData();
        members.value = [];
        trips.value = [];
        memberNames.value = ['', '', '', '', ''];
        initialized.value = false;
        showToast('数据已重置');
      }
    }

    // 新建旅行
    function openNewTrip() {
      editingTrip.value = null;
      Object.assign(tripForm, {
        destination: '',
        startDate: '',
        endDate: '',
        members: [...members.value],
        totalBudget: 0,
        totalExpense: 0,
        notes: '',
        status: 'completed',
        days: []
      });
      showTripModal.value = true;
    }

    // 编辑旅行
    function editTrip(trip) {
      editingTrip.value = trip;
      Object.assign(tripForm, JSON.parse(JSON.stringify(trip)));
      showTripModal.value = true;
      showDetailModal.value = false;
    }

    // 保存旅行
    async function saveTrip() {
      if (!tripForm.destination || !tripForm.startDate || !tripForm.endDate) {
        showToast('请填写完整信息', true);
        return;
      }
      if (tripForm.members.length === 0) {
        showToast('请选择参与成员', true);
        return;
      }

      // 生成每日活动
      const days = [];
      const start = new Date(tripForm.startDate);
      const end = new Date(tripForm.endDate);
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const existingDay = tripForm.days.find(day =>
          new Date(day.date).toDateString() === d.toDateString()
        );
        days.push(existingDay || {
          date: d.toISOString().split('T')[0],
          activities: []
        });
      }
      tripForm.days = days;

      if (editingTrip.value) {
        const idx = trips.value.findIndex(t => t.id === editingTrip.value.id);
        if (idx !== -1) {
          trips.value[idx] = { ...tripForm, id: editingTrip.value.id };
        }
      } else {
        trips.value.push({ ...tripForm, id: genId() });
      }

      await saveData({ members: members.value, trips: trips.value });
      showTripModal.value = false;
      showToast(editingTrip.value ? '旅行记录已更新' : '旅行记录已保存');
    }

    // 删除旅行
    async function deleteTrip(trip) {
      if (confirm(`确定删除 "${trip.destination}" 的旅行记录吗？`)) {
        trips.value = trips.value.filter(t => t.id !== trip.id);
        await saveData({ members: members.value, trips: trips.value });
        showDetailModal.value = false;
        showToast('已删除');
      }
    }

    // 添加活动
    function addActivity(dayIndex) {
      tripForm.days[dayIndex].activities.push({
        id: genId(),
        type: 'scenic',
        name: '',
        rating: 4,
        review: '',
        expense: 0,
        time: '09:00'
      });
    }

    // 删除活动
    function removeActivity(dayIndex, actIndex) {
      tripForm.days[dayIndex].activities.splice(actIndex, 1);
    }

    // 添加一天
    function addDay() {
      const lastDay = tripForm.days[tripForm.days.length - 1];
      const nextDate = lastDay ?
        new Date(new Date(lastDay.date).getTime() + 86400000).toISOString().split('T')[0] :
        tripForm.startDate;
      tripForm.days.push({ date: nextDate, activities: [] });
    }

    // 查看旅行详情
    function viewTripDetail(trip) {
      viewingTrip.value = trip;
      showDetailModal.value = true;
    }

    // 获取成员颜色
    function getMemberColor(member) {
      const idx = members.value.indexOf(member);
      return MEMBER_COLORS[idx % MEMBER_COLORS.length];
    }

    // Toast通知
    function showToast(msg, isError = false) {
      toast.value = { msg, isError };
      setTimeout(() => { toast.value = null; }, 3000);
    }

    // 切换标签
    function switchTab(tab) {
      currentTab.value = tab;
      selectedMember.value = null;
      nextTick(() => {
        if (tab === 'dashboard') initCharts();
        if (tab === 'map') initMap();
      });
    }

    // ===== 图表 =====

    let barChart, pieChart, mapChart;

    function initCharts() {
      // 柱状图 - 月度旅行次数
      if (!document.getElementById('barChart')) return;
      barChart = echarts.init(document.getElementById('barChart'));
      barChart.setOption({
        tooltip: { trigger: 'axis', backgroundColor: '#fff', borderColor: '#e0e0e0', textStyle: { color: '#333' } },
        grid: { left: 50, right: 20, top: 20, bottom: 30 },
        xAxis: {
          type: 'category',
          data: ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'],
          axisLine: { lineStyle: { color: '#e0e0e0' } },
          axisLabel: { fontSize: 11, color: '#666' }
        },
        yAxis: { type: 'value', axisLine: { show: false }, splitLine: { lineStyle: { color: '#f0f0f0' } }, axisLabel: { fontSize: 11 } },
        series: [{
          data: monthlyData.value,
          type: 'bar',
          barWidth: '50%',
          itemStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: '#3da882' },
              { offset: 1, color: '#2d8a6e' }
            ]),
            borderRadius: [4, 4, 0, 0]
          },
          label: { show: true, position: 'top', fontSize: 11, color: '#2d8a6e' }
        }]
      });

      // 饼图 - 成员旅行占比
      if (!document.getElementById('pieChart')) return;
      pieChart = echarts.init(document.getElementById('pieChart'));
      pieChart.setOption({
        tooltip: { trigger: 'item', formatter: '{b}: {c}次 ({d}%)', backgroundColor: '#fff', borderColor: '#e0e0e0', textStyle: { color: '#333' } },
        legend: { bottom: 10, left: 'center', textStyle: { fontSize: 12 } },
        series: [{
          type: 'pie',
          radius: ['40%', '70%'],
          avoidLabelOverlap: false,
          itemStyle: { borderRadius: 8, borderColor: '#fff', borderWidth: 2 },
          label: { show: false },
          emphasis: { label: { show: true, fontSize: 14, fontWeight: 'bold' } },
          data: memberStats.value.map((m, i) => ({
            value: m.tripCount,
            name: m.name,
            itemStyle: { color: MEMBER_COLORS[i % MEMBER_COLORS.length] }
          }))
        }]
      });
    }

    function initMap() {
      if (!document.getElementById('worldMap') || mapChart) return;
      mapChart = echarts.init(document.getElementById('worldMap'));

      fetch('https://geo.datav.aliyun.com/areas_v3/bound/world.json')
        .then(r => r.json())
        .then(chinaJson => {
          echarts.registerMap('world', chinaJson);
          renderMap();
        })
        .catch(() => {
          // 如果地图加载失败，使用简单的散点图
          renderSimpleMap();
        });
    }

    function renderMap() {
      if (!mapChart) return;
      mapChart.setOption({
        tooltip: {
          trigger: 'item',
          formatter: (p) => `${p.data.name}<br/>旅行次数: ${p.data.tripCount}<br/>参与成员: ${p.data.members.join('、')}`
        },
        geo: {
          map: 'world',
          roam: true,
          zoom: 1.2,
          center: [10, 25],
          itemStyle: { areaColor: '#e8f5e9', borderColor: '#a5d6a7' },
          emphasis: {
            itemStyle: { areaColor: '#c8e6c9' },
            label: { show: true, color: '#1b5e20' }
          },
          nameMap: {
            'China': '中国', 'Japan': '日本', 'South Korea': '韩国',
            'Thailand': '泰国', 'Singapore': '新加坡', 'Indonesia': '印度尼西亚',
            'Malaysia': '马来西亚', 'Vietnam': '越南', 'Philippines': '菲律宾',
            'United States': '美国', 'United Kingdom': '英国', 'France': '法国',
            'Germany': '德国', 'Italy': '意大利', 'Spain': '西班牙',
            'Australia': '澳大利亚', 'New Zealand': '新西兰', 'Canada': '加拿大',
            'Maldives': '马尔代夫', 'India': '印度', 'Russia': '俄罗斯',
            'United Arab Emirates': '阿联酋', 'Turkey': '土耳其', 'Egypt': '埃及',
            'South Africa': '南非', 'Brazil': '巴西', 'Mexico': '墨西哥',
            'Argentina': '阿根廷', 'Chile': '智利', 'Peru': '秘鲁'
          }
        },
        series: [{
          type: 'effectScatter',
          coordinateSystem: 'geo',
          data: mapData.value,
          symbolSize: (val) => Math.min(25, 10 + val[2] * 5),
          showEffectOn: 'render',
          rippleEffect: { brushType: 'stroke', scale: 3 },
          itemStyle: { color: '#2d8a6e', shadowBlur: 10, shadowColor: '#333' },
          label: {
            show: true,
            position: 'right',
            formatter: '{b}',
            fontSize: 11,
            color: '#333'
          }
        }]
      });

      window.addEventListener('resize', () => mapChart?.resize());
    }

    function renderSimpleMap() {
      if (!mapChart) return;
      mapChart.setOption({
        title: { text: '旅行足迹（地图加载中...）', left: 'center', textStyle: { fontSize: 14, fontWeight: 'normal' } },
        tooltip: {
          trigger: 'item',
          formatter: (p) => `${p.data.name}<br/>旅行次数: ${p.data.tripCount}`
        },
        xAxis: { type: 'value', min: -180, max: 180, axisLabel: { show: false }, splitLine: { show: false } },
        yAxis: { type: 'value', min: -60, max: 80, axisLabel: { show: false }, splitLine: { show: false } },
        series: [{
          type: 'scatter',
          data: mapData.value.map(d => ({
            value: [d.value[0], d.value[1]],
            name: d.name,
            tripCount: d.tripCount,
            symbolSize: Math.min(30, 8 + d.tripCount * 5)
          })),
          itemStyle: { color: '#2d8a6e' },
          label: { show: true, position: 'right', formatter: '{b}', fontSize: 10 }
        }]
      });
    }

    // 生命周期
    onMounted(() => {
      initApp();
      nextTick(() => {
        if (initialized.value) initCharts();
      });
    });

    // 监听标签切换
    watch(currentTab, (newTab) => {
      nextTick(() => {
        if (newTab === 'dashboard') {
          setTimeout(initCharts, 100);
        } else if (newTab === 'map') {
          setTimeout(initMap, 100);
        }
      });
    });

    // ===== 返回 =====
    return {
      // 状态
      initialized, currentYear, currentTab, members, trips,
      memberNames, selectedMember, selectedMonth, toast,
      filterMember, filterMonth, searchKeyword,
      showTripModal, showPlanModal, showDetailModal,
      editingTrip, viewingTrip, tripForm,
      // 计算
      filteredTrips, yearStats, monthlyData, memberStats,
      mapData, memberTravelMap,
      // 方法
      saveMembers, resetAllData, openNewTrip, editTrip, saveTrip, deleteTrip,
      addActivity, removeActivity, addDay, viewTripDetail,
      getMemberColor, showToast, switchTab,
      // 工具
      MEMBER_COLORS, getCityCoord, genId, formatDate, calcDays, getMonthName
    };
  },

  template: `
    <!-- ===== 初始化向导 ===== -->
    <div v-if="!initialized" class="setup-wizard">
      <div class="setup-card">
        <div class="logo">🌍</div>
        <h1>家庭旅行记录</h1>
        <p class="subtitle">记录每一次美好旅程，珍藏每一段温馨回忆</p>

        <div class="member-input-group">
          <div v-for="(name, i) in memberNames" :key="i" class="member-input-item">
            <span class="member-avatar-colors" :style="{background: MEMBER_COLORS[i]}">
              {{ members[i] ? members[i][0] : (i+1) }}
            </span>
            <input
              v-model="memberNames[i]"
              :placeholder="'成员' + (i+1)"
              maxlength="6"
            />
            <span v-if="memberNames[i]" class="remove-btn" @click="memberNames[i] = ''">×</span>
          </div>
        </div>

        <button class="setup-btn setup-btn-primary" @click="saveMembers">
          开始使用 →
        </button>
      </div>
    </div>

    <!-- ===== 主应用 ===== -->
    <div v-else class="app-container">
      <!-- 顶部导航 -->
      <nav class="top-nav">
        <div class="nav-logo">
          <span class="emoji">🌍</span>
          家庭旅行记录
        </div>
        <div class="nav-links">
          <button class="nav-link" :class="{active: currentTab === 'dashboard'}" @click="switchTab('dashboard')">
            📊 仪表盘
          </button>
          <button class="nav-link" :class="{active: currentTab === 'calendar'}" @click="switchTab('calendar')">
            📅 出行日历
          </button>
          <button class="nav-link" :class="{active: currentTab === 'records'}" @click="switchTab('records')">
            📝 旅行记录
          </button>
          <button class="nav-link" :class="{active: currentTab === 'members'}" @click="switchTab('members')">
            👨‍👩‍👧‍👦 成员视图
          </button>
          <button class="nav-link" :class="{active: currentTab === 'map'}" @click="switchTab('map')">
            🗺️ 足迹地图
          </button>
          <button class="nav-link" :class="{active: currentTab === 'planner'}" @click="switchTab('planner')">
            ✈️ 行程规划
          </button>
        </div>
        <div class="nav-actions">
          <select class="nav-year" v-model="currentYear">
            <option v-for="y in [2024,2025,2026,2027]" :key="y" :value="y">{{ y }}年</option>
          </select>
          <button class="nav-reset" @click="resetAllData">重置数据</button>
        </div>
      </nav>

      <!-- 主内容 -->
      <main class="main-content">

        <!-- ===== 仪表盘 ===== -->
        <div v-if="currentTab === 'dashboard'" class="tab-content">
          <!-- 统计卡片 -->
          <div class="stats-grid">
            <div class="stat-card">
              <div class="stat-icon">✈️</div>
              <div class="stat-value">{{ yearStats.tripCount }}</div>
              <div class="stat-label">年度旅行次数</div>
            </div>
            <div class="stat-card">
              <div class="stat-icon">💰</div>
              <div class="stat-value">{{ yearStats.totalExpense.toLocaleString() }}</div>
              <div class="stat-label">年度总支出 (元)</div>
            </div>
            <div class="stat-card">
              <div class="stat-icon">🏙️</div>
              <div class="stat-value">{{ yearStats.cityCount }}</div>
              <div class="stat-label">去过城市数</div>
            </div>
            <div class="stat-card">
              <div class="stat-icon">⭐</div>
              <div class="stat-value">{{ yearStats.avgRating }}</div>
              <div class="stat-label">平均景点评分</div>
            </div>
          </div>

          <!-- 图表区 -->
          <div class="dashboard-grid">
            <div class="chart-card">
              <h3>📊 月度旅行次数</h3>
              <div id="barChart" class="chart-container"></div>
            </div>
            <div class="chart-card">
              <h3>👨‍👩‍👧‍👦 成员旅行分布</h3>
              <div id="pieChart" class="chart-container"></div>
            </div>
          </div>

          <!-- 最近旅行 -->
          <h3 class="section-title">📍 最近旅行</h3>
          <div v-if="filteredTrips.length === 0" class="empty-state">
            <div class="empty-icon">🏖️</div>
            <h3>暂无旅行记录</h3>
            <p>点击上方「旅行记录」添加你的第一次家庭旅行吧！</p>
          </div>
          <div v-else class="trips-grid">
            <div v-for="trip in filteredTrips.slice(0, 6)" :key="trip.id" class="trip-card" @click="viewTripDetail(trip)">
              <div class="trip-card-header">
                <div>
                  <div class="trip-dest">🏠 {{ trip.destination }}</div>
                  <div class="trip-dates">{{ trip.startDate }} ~ {{ trip.endDate }}</div>
                </div>
                <span class="trip-status" :class="trip.status">{{ trip.status === 'completed' ? '已完成' : '规划中' }}</span>
              </div>
              <div class="trip-card-body">
                <div class="trip-members">
                  <span v-for="m in trip.members" :key="m" class="member-tag" :style="{background: getMemberColor(m)}">{{ m }}</span>
                </div>
                <p v-if="trip.notes" style="font-size: 13px; color: #666;">{{ trip.notes }}</p>
              </div>
              <div class="trip-card-footer">
                <span class="trip-expense">预算 {{ trip.totalBudget?.toLocaleString() }}元 → 实付 <strong>{{ trip.totalExpense?.toLocaleString() }}元</strong></span>
                <span class="trip-rating">⭐ {{ trip.days?.flatMap(d => d.activities).reduce((s, a) => s + (a.rating || 0), 0) / (trip.days?.flatMap(d => d.activities).length || 1) || 0 }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- ===== 出行日历 ===== -->
        <div v-if="currentTab === 'calendar'" class="tab-content">
          <div class="section-header">
            <h2>📅 {{ currentYear }} 年出行日历</h2>
          </div>

          <div class="calendar-grid">
            <div v-for="(month, i) in [1,2,3,4,5,6,7,8,9,10,11,12]" :key="month" class="calendar-month" :class="{ 'has-trips': monthlyData[i] > 0 }">
              <div class="month-name">{{ getMonthName(i) }}</div>
              <div class="month-trips">{{ monthlyData[i] || '-' }}</div>
              <div class="month-label">次出行</div>
            </div>
          </div>

          <h3 class="section-title">👨‍👩‍👧‍👦 成员出行分布</h3>
          <div v-for="(count, monthIdx) in 12" :key="monthIdx" class="member-month-row" style="margin-bottom: 12px; background: white; border-radius: 8px; padding: 12px 16px; box-shadow: var(--shadow);">
            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 8px;">
              <strong style="width: 60px;">{{ getMonthName(monthIdx) }}</strong>
              <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                <template v-for="m in members" :key="m">
                  <span v-if="memberTravelMap[m]?.[monthIdx]" class="member-tag" :style="{background: getMemberColor(m), fontSize: '11px', padding: '2px 8px'}">
                    {{ m }} ({{ memberTravelMap[m][monthIdx] }})
                  </span>
                </template>
                <span v-if="!members.some(m => memberTravelMap[m]?.[monthIdx])" style="color: #ccc; font-size: 12px;">无出行</span>
              </div>
            </div>
          </div>
        </div>

        <!-- ===== 旅行记录 ===== -->
        <div v-if="currentTab === 'records'" class="tab-content">
          <div class="section-header">
            <h2>📝 旅行记录</h2>
            <div class="filter-bar">
              <input v-model="searchKeyword" class="filter-input" placeholder="搜索目的地..." />
              <select v-model="filterMember" class="filter-select">
                <option value="">全部成员</option>
                <option v-for="m in members" :key="m" :value="m">{{ m }}</option>
              </select>
              <select v-model="filterMonth" class="filter-select">
                <option value="">全部月份</option>
                <option v-for="(name, i) in ['一月','二月','三月','四月','五月','六月','七月','八月','九月','十月','十一月','十二月']" :key="i" :value="i+1">{{ name }}</option>
              </select>
              <button class="btn btn-primary" @click="openNewTrip">+ 新增旅行</button>
            </div>
          </div>

          <div v-if="filteredTrips.length === 0" class="empty-state">
            <div class="empty-icon">📔</div>
            <h3>暂无旅行记录</h3>
            <p>记录你的第一次家庭旅行吧！</p>
          </div>
          <div v-else class="trips-grid">
            <div v-for="trip in filteredTrips" :key="trip.id" class="trip-card" @click="viewTripDetail(trip)">
              <div class="trip-card-header">
                <div>
                  <div class="trip-dest">🏠 {{ trip.destination }}</div>
                  <div class="trip-dates">{{ trip.startDate }} ~ {{ trip.endDate }} ({{ calcDays(trip.startDate, trip.endDate) }}天)</div>
                </div>
                <span class="trip-status" :class="trip.status">{{ trip.status === 'completed' ? '已完成' : '规划中' }}</span>
              </div>
              <div class="trip-card-body">
                <div class="trip-members">
                  <span v-for="m in trip.members" :key="m" class="member-tag" :style="{background: getMemberColor(m)}">{{ m }}</span>
                </div>
                <p v-if="trip.notes" style="font-size: 13px; color: #666;">{{ trip.notes }}</p>
                <div style="margin-top: 8px; font-size: 12px; color: #999;">
                  景点 {{ trip.days?.flatMap(d => d.activities.filter(a => a.type === 'scenic')).length || 0 }} 个 ·
                  餐厅 {{ trip.days?.flatMap(d => d.activities.filter(a => a.type === 'restaurant')).length || 0 }} 个
                </div>
              </div>
              <div class="trip-card-footer">
                <span class="trip-expense">
                  <strong>{{ trip.totalExpense?.toLocaleString() }}</strong> 元
                </span>
                <span class="trip-rating">⭐ {{ (trip.days?.flatMap(d => d.activities).reduce((s, a) => s + (a.rating || 0), 0) / (trip.days?.flatMap(d => d.activities).filter(a => a.rating).length || 1)).toFixed(1) || '-' }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- ===== 成员视图 ===== -->
        <div v-if="currentTab === 'members'" class="tab-content">
          <div class="section-header">
            <h2>👨‍👩‍👧‍👦 成员视图</h2>
          </div>

          <div class="members-grid">
            <div
              v-for="(stat, i) in memberStats"
              :key="stat.name"
              class="member-card"
              :class="{active: selectedMember === stat.name}"
              @click="selectedMember = selectedMember === stat.name ? null : stat.name"
            >
              <div class="member-avatar" :style="{background: stat.color}">{{ stat.name[0] }}</div>
              <div class="member-name">{{ stat.name }}</div>
              <div class="member-stats">
                <span><strong>{{ stat.tripCount }}</strong>次旅行</span>
                <span><strong>{{ stat.cityCount }}</strong>个城市</span>
              </div>
            </div>
          </div>

          <!-- 选中成员的详细时间线 -->
          <div v-if="selectedMember" class="member-detail">
            <h3 class="section-title">{{ selectedMember }} 的旅行时间线</h3>
            <div class="member-timeline">
              <template v-for="trip in trips.filter(t => t.members.includes(selectedMember) && new Date(t.startDate).getFullYear() === currentYear)" :key="trip.id">
                <div class="timeline-item">
                  <div class="timeline-dot" :style="{background: getMemberColor(selectedMember)}"></div>
                  <div class="timeline-date">{{ trip.startDate }} ~ {{ trip.endDate }}</div>
                  <div class="timeline-dest">🏠 {{ trip.destination }}</div>
                  <div style="font-size: 13px; color: #666; margin-top: 4px;">{{ trip.notes || '无备注' }}</div>
                </div>
              </template>
              <div v-if="trips.filter(t => t.members.includes(selectedMember) && new Date(t.startDate).getFullYear() === currentYear).length === 0" style="color: #999; text-align: center; padding: 20px;">
                {{ currentYear }}年暂无旅行记录
              </div>
            </div>
          </div>
        </div>

        <!-- ===== 足迹地图 ===== -->
        <div v-if="currentTab === 'map'" class="tab-content">
          <div class="map-card">
            <h3>🗺️ {{ currentYear }}年旅行足迹</h3>
            <div id="worldMap" class="map-container"></div>
          </div>

          <!-- 已访问城市列表 -->
          <div v-if="mapData.length > 0" style="margin-top: 20px; background: white; border-radius: 12px; padding: 20px; box-shadow: var(--shadow);">
            <h3 class="section-title">已访问城市</h3>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px;">
              <div v-for="city in mapData" :key="city.name" style="display: flex; align-items: center; gap: 10px; padding: 10px; background: #f8faf8; border-radius: 8px;">
                <span style="font-size: 24px;">📍</span>
                <div>
                  <div style="font-weight: 600;">{{ city.name }}</div>
                  <div style="font-size: 12px; color: #666;">{{ city.tripCount }}次旅行</div>
                  <div style="font-size: 11px; color: #999; margin-top: 2px;">
                    <span v-for="m in city.members" :key="m" class="member-tag" :style="{background: getMemberColor(m), fontSize: '10px', padding: '1px 6px', marginRight: '2px'}">{{ m }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ===== 行程规划 ===== -->
        <div v-if="currentTab === 'planner'" class="tab-content">
          <div class="section-header">
            <h2>✈️ 行程规划</h2>
          </div>

          <!-- 规划中的旅行 -->
          <h3 class="section-title">🗓️ 规划中的行程</h3>
          <div v-if="trips.filter(t => t.status === 'planning').length === 0" class="empty-state">
            <div class="empty-icon">✈️</div>
            <h3>暂无规划中的行程</h3>
            <p>创建一个新行程，开始规划你的下一次旅行吧！</p>
          </div>
          <div v-else class="trips-grid">
            <div v-for="trip in trips.filter(t => t.status === 'planning')" :key="trip.id" class="trip-card" @click="editTrip(trip)">
              <div class="trip-card-header">
                <div>
                  <div class="trip-dest">🏠 {{ trip.destination }}</div>
                  <div class="trip-dates">{{ trip.startDate }} ~ {{ trip.endDate }}</div>
                </div>
                <span class="trip-status planning">规划中</span>
              </div>
              <div class="trip-card-body">
                <div class="trip-members">
                  <span v-for="m in trip.members" :key="m" class="member-tag" :style="{background: getMemberColor(m)}">{{ m }}</span>
                </div>
              </div>
              <div class="trip-card-footer">
                <span class="trip-expense">预算 <strong>{{ trip.totalBudget?.toLocaleString() }}</strong> 元</span>
                <button class="btn btn-secondary" style="padding: 4px 12px; font-size: 12px;" @click.stop="editTrip(trip)">编辑</button>
              </div>
            </div>
          </div>

          <div style="margin-top: 30px;">
            <button class="btn btn-accent" @click="openNewTrip(); tripForm.status = 'planning'">
              + 创建新行程规划
            </button>
          </div>

          <!-- 历史规划（已完成） -->
          <h3 class="section-title" style="margin-top: 40px;">✅ 已完成的行程（可参考）</h3>
          <div class="trips-grid">
            <div v-for="trip in trips.filter(t => t.status === 'completed').slice(0, 3)" :key="trip.id" class="trip-card" @click="viewTripDetail(trip)">
              <div class="trip-card-header">
                <div>
                  <div class="trip-dest">🏠 {{ trip.destination }}</div>
                  <div class="trip-dates">{{ trip.startDate }}</div>
                </div>
                <span class="trip-status completed">已完成</span>
              </div>
              <div class="trip-card-body">
                <div class="trip-members">
                  <span v-for="m in trip.members" :key="m" class="member-tag" :style="{background: getMemberColor(m)}">{{ m }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

      </main>
    </div>

    <!-- ===== 旅行详情模态框 ===== -->
    <div v-if="showDetailModal" class="modal-overlay" @click.self="showDetailModal = false">
      <div class="modal">
        <div class="modal-header">
          <h3>📍 {{ viewingTrip?.destination }}</h3>
          <button class="modal-close" @click="showDetailModal = false">×</button>
        </div>
        <div class="modal-body">
          <div v-if="viewingTrip" style="max-height: 60vh; overflow-y: auto;">
            <!-- 基本信息 -->
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 20px;">
              <div style="background: #f8faf8; padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: #666;">日期</div>
                <div style="font-weight: 600;">{{ viewingTrip.startDate }} ~ {{ viewingTrip.endDate }}</div>
              </div>
              <div style="background: #f8faf8; padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: #666;">旅行天数</div>
                <div style="font-weight: 600;">{{ calcDays(viewingTrip.startDate, viewingTrip.endDate) }}天</div>
              </div>
              <div style="background: #f8faf8; padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: #666;">预算</div>
                <div style="font-weight: 600; color: var(--primary);">{{ viewingTrip.totalBudget?.toLocaleString() }}元</div>
              </div>
              <div style="background: #f8faf8; padding: 12px; border-radius: 8px;">
                <div style="font-size: 12px; color: #666;">实际支出</div>
                <div style="font-weight: 600; color: var(--primary);">{{ viewingTrip.totalExpense?.toLocaleString() }}元</div>
              </div>
            </div>

            <div class="trip-members" style="margin-bottom: 16px;">
              <span v-for="m in viewingTrip.members" :key="m" class="member-tag" :style="{background: getMemberColor(m)}">{{ m }}</span>
            </div>

            <p v-if="viewingTrip.notes" style="color: #666; font-size: 14px; margin-bottom: 20px;">📝 {{ viewingTrip.notes }}</p>

            <!-- 每日活动 -->
            <div v-for="(day, di) in viewingTrip.days" :key="di" class="day-section">
              <div class="day-header">
                📅 {{ day.date }}
                <span style="font-size: 12px; color: #999; font-weight: normal;">
                  ({{ day.activities.length }}项活动)
                </span>
              </div>

              <div v-if="day.activities.length === 0" style="color: #ccc; font-size: 13px; padding: 8px 0;">
                暂无安排
              </div>

              <div v-for="act in day.activities" :key="act.id" class="activity-item">
                <div class="activity-icon">{{ act.type === 'scenic' ? '🏞️' : '🍜' }}</div>
                <div class="activity-info">
                  <div class="name">
                    {{ act.name }}
                    <span v-if="act.time" style="font-size: 11px; color: #999; margin-left: 6px;">{{ act.time }}</span>
                  </div>
                  <div v-if="act.review" class="review">{{ act.review }}</div>
                </div>
                <div class="activity-meta">
                  <div class="rating">⭐ {{ act.rating }}</div>
                  <div v-if="act.expense" class="expense"><strong>{{ act.expense }}</strong>元</div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-danger" @click="deleteTrip(viewingTrip)">🗑️ 删除</button>
          <button class="btn btn-secondary" @click="editTrip(viewingTrip)">✏️ 编辑</button>
        </div>
      </div>
    </div>

    <!-- ===== 新建/编辑旅行模态框 ===== -->
    <div v-if="showTripModal" class="modal-overlay" @click.self="showTripModal = false">
      <div class="modal" style="max-width: 720px;">
        <div class="modal-header">
          <h3>{{ editingTrip ? '✏️ 编辑旅行' : '➕ 新建旅行' }}</h3>
          <button class="modal-close" @click="showTripModal = false">×</button>
        </div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">目的地 *</label>
            <input v-model="tripForm.destination" class="form-input" placeholder="例如：成都、杭州、东京" />
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label">开始日期 *</label>
              <input v-model="tripForm.startDate" type="date" class="form-input" />
            </div>
            <div class="form-group">
              <label class="form-label">结束日期 *</label>
              <input v-model="tripForm.endDate" type="date" class="form-input" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">参与成员 *</label>
            <div class="checkbox-group">
              <label
                v-for="m in members" :key="m"
                class="checkbox-item"
                :class="{ checked: tripForm.members.includes(m) }"
              >
                <input type="checkbox" :value="m" v-model="tripForm.members" />
                {{ m }}
              </label>
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label">预算 (元)</label>
              <input v-model.number="tripForm.totalBudget" type="number" class="form-input" placeholder="0" />
            </div>
            <div class="form-group">
              <label class="form-label">实际支出 (元)</label>
              <input v-model.number="tripForm.totalExpense" type="number" class="form-input" placeholder="0" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">状态</label>
            <select v-model="tripForm.status" class="form-select">
              <option value="completed">已完成</option>
              <option value="planning">规划中</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">备注</label>
            <textarea v-model="tripForm.notes" class="form-textarea" placeholder="旅行亮点、注意事项等..."></textarea>
          </div>

          <!-- 每日活动安排 -->
          <div v-if="tripForm.startDate && tripForm.endDate" style="margin-top: 20px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
              <label class="form-label" style="margin: 0;">每日活动安排</label>
              <button class="btn btn-secondary" style="padding: 4px 12px; font-size: 12px;" @click="addDay">+ 添加一天</button>
            </div>

            <div class="plan-days">
              <div v-for="(day, di) in tripForm.days" :key="di" class="plan-day">
                <div class="day-header" style="cursor: pointer;" @click="addActivity(di)">
                  📅 {{ day.date }}
                  <span style="font-size: 11px; color: var(--primary); margin-left: auto;">+ 添加活动</span>
                </div>

                <div v-for="(act, ai) in day.activities" :key="ai" class="plan-activity" style="margin-top: 8px;">
                  <input v-model="act.time" type="time" class="form-input" style="width: 100px;" />
                  <select v-model="act.type" class="form-select">
                    <option value="scenic">🏞️ 景点</option>
                    <option value="restaurant">🍜 餐厅</option>
                    <option value="hotel">🏨 住宿</option>
                    <option value="transport">🚗 交通</option>
                    <option value="other">📌 其他</option>
                  </select>
                  <input v-model="act.name" class="form-input" placeholder="名称" />
                  <input v-model="act.review" class="form-input" placeholder="简短评价" />
                  <input v-model.number="act.expense" type="number" class="form-input" placeholder="费用" style="width: 70px;" />
                  <select v-model.number="act.rating" class="form-select" style="width: 70px;">
                    <option v-for="r in [5,4.5,4,3.5,3,2.5,2,1.5,1]" :key="r" :value="r">{{ r }}⭐</option>
                  </select>
                  <button class="btn btn-danger" style="padding: 4px 8px; font-size: 11px;" @click="removeActivity(di, ai)">×</button>
                </div>

                <div v-if="day.activities.length === 0" style="color: #ccc; font-size: 12px; padding: 4px 0;">
                  暂无活动，点击上方添加
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" @click="showTripModal = false">取消</button>
          <button class="btn btn-primary" @click="saveTrip">保存</button>
        </div>
      </div>
    </div>

    <!-- ===== Toast ===== -->
    <div v-if="toast" class="toast" :class="{error: toast.isError}">
      {{ toast.msg }}
    </div>
  `
});

app.mount('#app');
