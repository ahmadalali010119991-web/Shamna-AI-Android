export const ARCHIVE_ASSET_USER_AGENT='MidanAlKhabarApp/1.3.12';

export function archiveAssetRequestOptions(){
 return {
  headers:{'user-agent':ARCHIVE_ASSET_USER_AGENT},
  redirect:'error',
  signal:AbortSignal.timeout(10000)
 };
}
