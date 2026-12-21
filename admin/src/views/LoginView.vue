<template>
  <div class="login-page">
    <n-card class="login-card" :bordered="false">
      <div class="mi-overline">Mi Casa · Admin</div>
      <h1 class="login-title">欢迎来到我家</h1>
      <p class="login-desc">输入管理后台密码，进入聚会与全量配置工作台</p>

      <n-form @submit.prevent="handleSubmit">
        <n-form-item label="管理员密码">
          <n-input
            v-model:value="password"
            type="password"
            show-password-on="click"
            placeholder="请输入 .env 配置的 ADMIN_PASSWORD"
            size="large"
            @keyup.enter="handleSubmit"
          />
        </n-form-item>
        <n-button
          type="primary"
          block
          size="large"
          :loading="loading"
          attr-type="submit"
        >
          进入管理后台
        </n-button>
      </n-form>

      <div class="login-footer">
        <n-button quaternary size="small" @click="toggleTheme">
          {{ isNight ? '切换日间燕麦米' : '切换夜宴深色' }}
        </n-button>
      </div>
    </n-card>
  </div>
</template>

<script setup>
/**
 * 管理员登录页
 * 验证 .env 配置的 ADMIN_PASSWORD，签发 7 天管理员 JWT 并跳转工作台。
 */
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { NCard, NForm, NFormItem, NInput, NButton, useMessage } from 'naive-ui';
import { adminApi } from '../api/admin.js';
import { setAdminToken } from '../api/http.js';
import { useAdminTheme } from '../theme.js';

const router = useRouter();
const message = useMessage();
const { isNight, toggleTheme } = useAdminTheme();

const password = ref('');
const loading = ref(false);

async function handleSubmit() {
  if (!password.value.trim()) {
    message.warning('请输入管理员密码');
    return;
  }
  loading.value = true;
  try {
    const res = await adminApi.login(password.value);
    setAdminToken(res.token);
    message.success('欢迎回来');
    router.replace('/dashboard');
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background-color: var(--c-bg);
}
.login-card {
  width: 100%;
  max-width: 400px;
  border-radius: 16px;
  border: 1px solid var(--c-line);
}
.login-title {
  margin: 6px 0 4px;
  font-size: 26px;
  font-weight: 600;
}
.login-desc {
  margin: 0 0 24px;
  font-size: 13px;
  color: var(--c-ink-2);
}
.login-footer {
  margin-top: 16px;
  text-align: center;
}
</style>
