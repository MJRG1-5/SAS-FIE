(() => {
  "use strict";
  let context, oscillator, gain, interval;
  function stop() {
    clearInterval(interval);
    interval = null;
    try { oscillator?.stop(); } catch {}
    oscillator?.disconnect();
    gain?.disconnect();
    oscillator = gain = null;
  }
  async function prepare() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error("Este navegador no permite reproducir el sonido local.");
    context ||= new Audio();
    await context.resume();
    if (context.state !== "running") throw new Error("Habilita el audio del navegador para escuchar la sirena local.");
  }
  function start() {
    stop();
    if (context?.state !== "running") return false;
    oscillator = context.createOscillator();
    gain = context.createGain();
    oscillator.type = "square";
    oscillator.frequency.value = 740;
    gain.gain.value = 0.035;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    let high = false;
    interval = setInterval(() => {
      high = !high;
      oscillator?.frequency.setValueAtTime(high ? 880 : 740, context.currentTime);
    }, 320);
    return true;
  }
  window.addEventListener("pagehide", stop);
  window.SasFieSound = Object.freeze({ prepare, start, stop });
})();
