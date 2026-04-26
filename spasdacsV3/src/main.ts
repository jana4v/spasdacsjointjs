import { createApp } from 'vue'
import '@joint/plus/joint-plus.css'
import './style.css'
import App from './App.vue'
import router from './router/index'

const app = createApp(App)
app.use(router)
app.mount('#app')
