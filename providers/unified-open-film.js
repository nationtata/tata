"use strict";
// Big Buck Bunny (2008), (c) Blender Foundation, CC BY 3.0.
// Mux's public HLS test stream is for exactly this film, never other content.
// License: https://peach.blender.org/about/
// Source: https://test-streams.mux.dev/
function lookup(type,id) {
  if(type!=="movie"||!["tt1254207","10378","tmdb:10378"].includes(String(id).toLowerCase()))return [];
  return [{kind:"master",url:"https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"}];
}
module.exports={lookup};
