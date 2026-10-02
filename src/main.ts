import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { missionRepository } from './repositories'
import { createMissionStore, missionStoreKey } from './composables/useMissions'
import './style.css'

createApp(App)
  .provide(missionStoreKey, createMissionStore(missionRepository))
  .use(router)
  .mount('#app')
