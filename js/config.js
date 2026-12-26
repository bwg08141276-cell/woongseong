// Firebase 연결 설정. 공개돼도 괜찮은 값이에요. (보안은 firestore.rules 가 맡아요)
// null 로 바꾸면 "미리보기"로 동작해요. (댓글과 추천이 내 기기에만 저장돼요)
export const FIREBASE = {
  apiKey: "AIzaSyA82IvqGDRy8ScsI8yMf_JFLERaDvh-cAk",
  authDomain: "woongseong-9be4a.firebaseapp.com",
  projectId: "woongseong-9be4a",
  storageBucket: "woongseong-9be4a.firebasestorage.app",
  messagingSenderId: "934201788478",
  appId: "1:934201788478:web:5a0f0faa2f9c692c78a96f",
};

export const COMMENT_MAX = 300;   // 댓글 글자 수 (바꾸면 firestore.rules 도 같이 바꿔야 해요)
export const WAIT_SECONDS = 10;   // 댓글을 연달아 달 때 기다리는 시간
