// Arus Balik 4H: dual-mode bot for btc-race-4h. node /bot/main.ts
import { runBars } from './vendor/makefun-bars.ts';
import { Bot } from './src/bot.ts';

const bot = new Bot();
await runBars({
  onHello(state) { bot.hello(state); },
  onBatch(state, batch) { return bot.batch(state, batch); },
});
