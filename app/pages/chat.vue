<script setup lang="ts">
// 백엔드 API 응답 타입
interface PolicySource {
  id: string;
  title: string;
  score: number;
  description: string;
  benefit_summary: string;
  category: string;
  region: string;
  apply_url: string;
  ministry: string;
  phone: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  type?: 'text' | 'action';
  actionLabel?: string;
  actionLink?: string;
}

// 사용자 프로필 (대화에서 수집된 정보)
interface UserProfile {
  age?: number;
  region?: string;
  employment_status?: string;
  income_level?: string;
  household_type?: string;
  [key: string]: any;
}

const router = useRouter();
const userInput = ref('');
const messages = ref<Message[]>([]);
const isTyping = ref(false);
const quickReplies = ref(['나에게 맞는 지원금 찾기', '청년 월세 지원', '실업 급여']);

// 대화 세션 관리 (백엔드에서 생성된 ID 사용)
const sessionId = ref<string | null>(null);
const userProfile = ref<UserProfile>({});

const route = useRoute();
const api = useApi();

onMounted(async () => {
  // 1. 개인화된 인사말 가져오기
  try {
    const response = await api.get<{ greeting: string }>('/api/chat/greeting');
    messages.value.push({
      id: 'greeting',
      role: 'assistant',
      text: response.greeting,
    });
  } catch (error) {
    messages.value.push({
      id: 'greeting',
      role: 'assistant',
      text: '안녕하세요! 무엇을 도와드릴까요?',
    });
  }

  const policyId = route.query.policy_id as string;
  if (policyId) {
    await sendMessage(`이 정책에 대해 자세히 알려줘: ${policyId}`);
  }
});

const messagesContainer = ref<HTMLElement | null>(null);
const chatInputRef = ref<{ focus: () => void } | null>(null);

const scrollToBottom = async () => {
  await nextTick();
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight;
  }
};

const sendMessage = async (text: string) => {
  if (!text.trim()) return;

  // Add User Message
  messages.value.push({
    id: Date.now().toString(),
    role: 'user',
    text: text,
  });

  userInput.value = '';
  await scrollToBottom();

  // SSE 스트리밍 호출
  isTyping.value = true;
  await scrollToBottom();

  const assistantMsgId = (Date.now() + 1).toString();
  let policies: PolicySource[] = [];

  try {
    // 새로운 conversation/stream 엔드포인트 사용
    const requestBody: { message: string; session_id?: string } = {
      message: text,
    };
    // session_id가 있으면 포함 (첫 요청 시에는 없음)
    if (sessionId.value) {
      requestBody.session_id = sessionId.value;
    }

    const api = useApi();
    let token = localStorage.getItem('access_token');
    
    let response = await fetch('/api/chat/conversation/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(requestBody),
    });

    // 토큰 만료 시 1회 재시도
    if (response.status === 401) {
      try {
        token = await api.refreshToken();
        response = await fetch('/api/chat/conversation/stream', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token && { Authorization: `Bearer ${token}` }),
          },
          body: JSON.stringify(requestBody),
        });
      } catch (refreshError) {
        // 리프레시 실패 시 에러 처리 (useApi에서 리다이렉트함)
        throw refreshError;
      }
    }

    if (!response.ok) {
      throw new Error('API Error');
    }

    const reader = response.body?.getReader();
    const decoder = new TextDecoder();

    if (!reader) {
      throw new Error('No reader available');
    }

    let buffer = '';
    let currentEvent = '';
    let firstTextReceived = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || ''; // 마지막 불완전한 라인은 버퍼에 유지

      for (const line of lines) {
        const trimmedLine = line.trim();
        if (!trimmedLine) continue;

        // event: 타입 파싱
        if (trimmedLine.startsWith('event:')) {
          currentEvent = trimmedLine.slice(6).trim();
          continue;
        }

        // data: 내용 파싱
        if (trimmedLine.startsWith('data:')) {
          const data = trimmedLine.slice(5).trim();

          try {
            if (currentEvent === 'session') {
              // session 이벤트: 백엔드에서 생성된 세션 ID 저장
              const parsed = JSON.parse(data);
              if (parsed.session_id) {
                sessionId.value = parsed.session_id;
              }
            } else if (currentEvent === 'message') {
              // message 이벤트: AI 응답 메시지 (스트리밍)
              const parsed = JSON.parse(data);
              if (parsed.text !== undefined) {
                if (!firstTextReceived) {
                  firstTextReceived = true;
                  isTyping.value = false;
                  messages.value.push({
                    id: assistantMsgId,
                    role: 'assistant',
                    text: '',
                  });
                }
                const assistantMsg = messages.value.find(m => m.id === assistantMsgId);
                if (assistantMsg) {
                  assistantMsg.text += parsed.text;
                }
              }
            } else if (currentEvent === 'profile') {
              // profile 이벤트: 수집된 사용자 정보
              const parsed = JSON.parse(data);
              userProfile.value = { ...userProfile.value, ...parsed };
            } else if (currentEvent === 'sources') {
              // sources 이벤트: 정책 배열
              policies = JSON.parse(data);
            } else if (currentEvent === 'answer') {
              // answer 이벤트: RAG 답변 스트리밍
              const parsed = JSON.parse(data);
              if (parsed.text !== undefined) {
                if (!firstTextReceived) {
                  firstTextReceived = true;
                  isTyping.value = false;
                  messages.value.push({
                    id: assistantMsgId,
                    role: 'assistant',
                    text: '',
                  });
                }
                const assistantMsg = messages.value.find(m => m.id === assistantMsgId);
                if (assistantMsg) {
                  assistantMsg.text += parsed.text;
                }
              }
            } else if (currentEvent === 'done') {
              // 스트리밍 완료
              break;
            }
          } catch (parseError) {
            console.debug('Failed to parse SSE data, might be non-JSON line:', parseError);
          }
        }
      }
      await scrollToBottom();
    }

    // 스트리밍 완료 후 타이핑 인디케이터 숨기기
    isTyping.value = false;

    // 정책이 있으면 store에 저장하고 액션 버튼 추가
    if (policies.length > 0) {
      setPolicyData(policies, userProfile.value);

      messages.value.push({
        id: (Date.now() + 2).toString(),
        role: 'assistant',
        text: '상세한 혜택 정보를 리포트로 정리해두었어요.',
        type: 'action',
        actionLabel: '결과 리포트 보기',
        actionLink: '/result',
      });
    }

  } catch (e) {
    isTyping.value = false;
    // 에러 메시지 추가
    const assistantMsg = messages.value.find(m => m.id === assistantMsgId);
    if (assistantMsg && !assistantMsg.text) {
      assistantMsg.text = '죄송합니다. 오류가 발생했습니다. 잠시 후 다시 시도해주세요.';
    } else if (!assistantMsg) {
      messages.value.push({
        id: assistantMsgId,
        role: 'assistant',
        text: '죄송합니다. 오류가 발생했습니다. 잠시 후 다시 시도해주세요.',
      });
    }
  }

  await scrollToBottom();

  // 응답 완료 후 입력창에 포커스
  await nextTick();
  chatInputRef.value?.focus();
};

const handleQuickReply = (option: string) => {
  sendMessage(option);
};

const handleAction = (link: string) => {
  router.push(link);
};

const goBack = () => {
  router.back();
};
</script>

<template>
  <div class="flex flex-col h-[100dvh] bg-gray-50">
    <!-- Header -->
    <header class="flex items-center px-4 py-3 bg-white border-b border-gray-100 shadow-sm z-10">
      <button @click="goBack" class="p-2 -ml-2 text-gray-600 rounded-full hover:bg-gray-100 active:scale-95">
        <span class="material-symbols-outlined">arrow_back</span>
      </button>
      <h1 class="ml-2 text-lg font-bold text-gray-900">Benny Pick</h1>
    </header>

    <!-- Messages Area -->
    <main ref="messagesContainer" class="flex-1 px-4 py-6 overflow-y-auto scroll-smooth">
      <div class="flex flex-col max-w-4xl mx-auto">
        <ChatBubble
          v-for="msg in messages"
          :key="msg.id"
          :role="msg.role"
          :text="msg.text"
          :actionLabel="(msg as any).actionLabel"
          :actionLink="(msg as any).actionLink"
          @action="handleAction"
        />
        <ChatTyping v-if="isTyping" />
      </div>
    </main>

    <!-- Bottom Area (Quick Replies + Input) -->
    <div class="flex-shrink-0 bg-white border-t border-gray-100">
      <div class="max-w-4xl px-4 py-3 mx-auto space-y-3">
        <!-- Quick Replies -->
        <ChatQuickReplies
          v-if="!isTyping && quickReplies.length > 0"
          :options="quickReplies"
          @select="handleQuickReply"
        />
        
        <!-- Input -->
        <ChatInput
          ref="chatInputRef"
          v-model="userInput"
          :disabled="isTyping"
          @submit="() => sendMessage(userInput)"
        />
      </div>
    </div>
  </div>
</template>
