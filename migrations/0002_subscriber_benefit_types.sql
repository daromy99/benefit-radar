-- 구독자가 함께 고르는 혜택 유형(BENEFIT_TYPES) 다중 선택.
-- 저장 형식은 target_group 과 같다: '전체' 또는 BENEFIT_TYPES 값의 쉼표 구분 문자열('cash,housing').
-- 기존 행은 DEFAULT 로 '전체'(= 모든 유형)가 된다.
ALTER TABLE subscribers ADD COLUMN benefit_types TEXT NOT NULL DEFAULT '전체';
