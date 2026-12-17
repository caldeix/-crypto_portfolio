import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { AppProvider } from './context/AppContext.jsx'
import { AccountProvider } from './context/AccountContext.jsx'
import { registerServiceWorker } from './registerServiceWorker.js'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AccountProvider>
      <AppProvider>
        <App />
      </AppProvider>
    </AccountProvider>
  </StrictMode>,
)

registerServiceWorker()
