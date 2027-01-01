// 화면 스크립트 공용 도우미. 이용자가 적은 글자는 항상 textContent 로만 넣는다.
export function $<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`missing element: ${selector}`);
  return el;
}

export function clone(templateId: string): HTMLElement {
  const fragment = $<HTMLTemplateElement>(templateId).content.cloneNode(true) as DocumentFragment;
  return fragment.firstElementChild as HTMLElement;
}

/** 글자를 넣고, 비어 있으면 숨긴다. */
export function setText(el: HTMLElement, text: string | null | undefined): void {
  el.textContent = text ?? '';
  el.hidden = !text;
}

export const feeText = (fee: number | null) => (fee === null ? '' : fee.toLocaleString('ko-KR'));
