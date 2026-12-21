/**
 * 管理后台路由配置与登录守卫
 * 使用 /admin/ history 前缀与 Express 静态托管路径保持一致，视图组件按路由懒加载拆包。
 */
import { createRouter, createWebHistory } from 'vue-router';
import AdminLayout from '../layouts/AdminLayout.vue';

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/LoginView.vue'),
    meta: { public: true },
  },
  {
    path: '/',
    component: AdminLayout,
    redirect: '/dashboard',
    children: [
      { path: 'dashboard', name: 'dashboard', component: () => import('../views/DashboardView.vue') },
      { path: 'gatherings', name: 'gatherings', component: () => import('../views/GatheringsView.vue') },
      { path: 'dishes', name: 'dishes', component: () => import('../views/DishesView.vue') },
      { path: 'activities', name: 'activities', component: () => import('../views/ActivitiesView.vue') },
      { path: 'users', name: 'users', component: () => import('../views/UsersView.vue') },
      { path: 'guide', name: 'guide', component: () => import('../views/GuideView.vue') },
      { path: 'settings', name: 'settings', component: () => import('../views/SettingsView.vue') },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
];

const router = createRouter({
  history: createWebHistory('/admin/'),
  routes,
});

router.beforeEach((to) => {
  const token = localStorage.getItem('micasa_admin_token');
  if (!to.meta.public && !token) {
    return '/login';
  }
  if (to.path === '/login' && token) {
    return '/dashboard';
  }
});

export default router;
