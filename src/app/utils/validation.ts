/**
 * 表单验证工具函数
 */

export const validateEmail = (email: string): string | null => {
  if (!email) {
    return '邮箱地址不能为空';
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return '请输入有效的邮箱地址';
  }

  return null;
};

export const validatePassword = (password: string): string | null => {
  if (!password) {
    return '密码不能为空';
  }

  if (password.length < 8) {
    return '密码长度至少为 8 个字符';
  }

  return null;
};

export const validatePasswordStrength = (password: string): {
  strength: 'weak' | 'medium' | 'strong';
  message: string;
} => {
  if (password.length < 8) {
    return { strength: 'weak', message: '密码太短' };
  }

  let score = 0;

  // 检查长度
  if (password.length >= 12) score++;

  // 检查包含数字
  if (/\d/.test(password)) score++;

  // 检查包含小写字母
  if (/[a-z]/.test(password)) score++;

  // 检查包含大写字母
  if (/[A-Z]/.test(password)) score++;

  // 检查包含特殊字符
  if (/[^a-zA-Z0-9]/.test(password)) score++;

  if (score <= 2) {
    return { strength: 'weak', message: '弱密码' };
  } else if (score <= 3) {
    return { strength: 'medium', message: '中等强度' };
  } else {
    return { strength: 'strong', message: '强密码' };
  }
};

export const validateConfirmPassword = (
  password: string,
  confirmPassword: string
): string | null => {
  if (!confirmPassword) {
    return '请确认密码';
  }

  if (password !== confirmPassword) {
    return '两次输入的密码不一致';
  }

  return null;
};

export const validateDisplayName = (name: string): string | null => {
  if (!name) {
    return '显示名称不能为空';
  }

  if (name.length < 2) {
    return '显示名称至少需要 2 个字符';
  }

  if (name.length > 50) {
    return '显示名称不能超过 50 个字符';
  }

  return null;
};
