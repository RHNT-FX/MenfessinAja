import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import { useAuthStore } from './stores/auth';
import './style.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
// Pulihkan sesi lebih dulu secara sinkron sebelum Vue Router mengevaluasi route guard awal
useAuthStore(pinia).initFromStorage();
app.use(router);

app.mount('#app');
