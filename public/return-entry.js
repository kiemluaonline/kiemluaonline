// Fallback when the public HTML is served directly from the static asset cache.
if(location.hostname==='nhiemvu.click'&&location.protocol==='http:'){
  const secure=new URL(location.href);
  secure.protocol='https:';secure.port='';
  location.replace(secure.href);
}
if (new URLSearchParams(location.search).has('link_return')) {
  document.documentElement.classList.add('link-return-entry');
}
