import { createRouter, createWebHashHistory } from 'vue-router'
import { missionRepository } from '../repositories'

export const router = createRouter({
  // Hash routing keeps direct links working on static hosts without server rewrites.
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      component: () => import('../pages/HomePage.vue'),
      meta: { title: '전체 조 현황' },
    },
    {
      path: '/teams/:teamId',
      component: () => import('../pages/TeamDetailPage.vue'),
      meta: { title: '우리 조 미션' },
    },
    {
      path: '/submit/:missionId',
      component: () => import('../pages/MissionSubmitPage.vue'),
      meta: { title: '미션 인증' },
    },
    {
      path: '/admin/login',
      component: () => import('../pages/AdminLoginPage.vue'),
      meta: { title: '관리자 로그인' },
    },
    {
      path: '/admin',
      component: () => import('../pages/AdminPage.vue'),
      meta: { title: '관리자 심사' },
    },
    {
      path: '/:pathMatch(.*)*',
      component: () => import('../pages/NotFoundPage.vue'),
      meta: { title: '페이지를 찾을 수 없음' },
    },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

router.beforeEach(async (to) => {
  if (to.path === '/admin' && !(await missionRepository.getAdminSession())) return '/admin/login'
})

router.afterEach((to) => {
  document.title = `${String(to.meta.title)} · RCY 친바조 미션`
})
