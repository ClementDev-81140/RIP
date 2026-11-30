import { MemoryGameStore } from './store.ts';
import { storeContract } from './testing/storeContract.ts';

storeContract('mémoire', () => new MemoryGameStore());
