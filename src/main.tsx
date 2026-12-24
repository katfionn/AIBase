import { createRoot } from 'react-dom/client'
import App from './app/App'
import './styles/index.css'
import { applyUiPreferencesToDom } from './app/utils/uiPreferences'

applyUiPreferencesToDom()
createRoot(document.getElementById('root')!).render(<App />)
