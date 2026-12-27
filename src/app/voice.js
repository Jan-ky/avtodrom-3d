// Голос инструктора. Берём только голос, который установлен на компьютере:
// остальные браузер озвучивает через интернет.

export class Voice {
  constructor(on) {
    this.on = on;
    this.onReady = () => {}; // голоса браузер находит не сразу
    this.voice = null;
    this.synth = window.speechSynthesis;
    if (!this.synth) return;
    const pick = () => {
      if (this.voice) return;
      this.voice = this.synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('ru') && v.localService) ?? null;
      if (this.voice) this.onReady();
    };
    pick();
    this.synth.addEventListener?.('voiceschanged', pick);
  }

  get ready() {
    return !!this.voice;
  }

  set(on) {
    this.on = on;
    if (!on) this.stop();
  }

  /** urgent — перебить то, что сейчас звучит. */
  say(text, urgent = false) {
    if (!this.on || !this.voice) return;
    if (urgent) this.synth.cancel();
    const phrase = new SpeechSynthesisUtterance(text);
    phrase.voice = this.voice;
    phrase.lang = this.voice.lang;
    phrase.rate = 1.08;
    this.synth.speak(phrase);
  }

  stop() {
    this.synth?.cancel();
  }
}
