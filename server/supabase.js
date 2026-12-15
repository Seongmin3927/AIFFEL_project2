// Supabase 클라이언트 만들기 (백엔드 전용).
// 쓰는 키는 publishable(anon) 키 하나뿐입니다. 이 키만으로는 아무 데이터도 못 읽고(RLS + 권한),
// 로그인한 사용자의 access token 을 함께 보내야 그 사용자 본인 행만 다룰 수 있습니다.
// RLS 를 우회하는 secret(service_role) 키는 쓰지 않습니다.
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  console.error(
    'SUPABASE_URL 과 SUPABASE_PUBLISHABLE_KEY 를 .env 에 넣어 주세요.\n' +
      '  Supabase 대시보드 → Project Settings → API Keys 의 publishable 키(sb_publishable_...)\n' +
      '  (예전 프로젝트라면 Legacy API keys 의 anon 키)'
  );
  process.exit(1);
}
if (/^sb_secret_/.test(key) || jwtRole(key) === 'service_role') {
  console.error('SUPABASE_PUBLISHABLE_KEY 에 secret(service_role) 키가 들어 있습니다. RLS 를 우회하므로 쓰지 않습니다. publishable(anon) 키로 바꿔 주세요.');
  process.exit(1);
}

const baseOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

/** 로그인 전용(가입·로그인·토큰 갱신). 데이터 조회에는 쓰지 않습니다. */
export function authClient() {
  return createClient(url, key, baseOptions);
}

/** 로그인한 사용자의 토큰으로 호출하는 클라이언트 → DB 에서 auth.uid() = 이 사용자, RLS 적용 */
export function userClient(accessToken) {
  return createClient(url, key, {
    ...baseOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/** JWT 의 내용(payload)을 읽기만 합니다(서명 검증은 Supabase 가 요청마다 합니다). */
export function decodeJwt(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function jwtRole(token) {
  return decodeJwt(token)?.role;
}

export const supabaseUrl = url;
