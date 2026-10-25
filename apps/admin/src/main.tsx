import { createRoot } from 'react-dom/client';
import {
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { vi } from './i18n/vi.js';
import '../../../packages/ui/tokens/tokens.css';
import './styles.css';

// S00 only mounts an empty shell: no product screens or controls.
const rootRoute = createRootRoute({
  component: () => (
    <main>
      <h1>{vi['nav.home']}</h1>
    </main>
  ),
});
const router = createRouter({ routeTree: rootRoute });
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');
createRoot(root).render(<RouterProvider router={router} />);
