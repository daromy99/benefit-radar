/** 메신저·SNS 앱 안에서 열린 브라우저인지. 저장소가 다른 브라우저와 분리되고 파일 저장이 막히는 경우가 많다. */
export function isInAppBrowser(userAgent: string): boolean {
  return /KAKAOTALK|KAKAOSTORY|NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\/|DaumApps|; wv\)/i.test(userAgent);
}
