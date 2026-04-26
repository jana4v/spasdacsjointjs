/**
 * Vue Router configuration for SPASDACS
 */

import { createRouter, createWebHistory } from "vue-router";
import DiagramList from "../pages/DiagramList.vue";
import EditorPage from "../pages/EditorPage.vue";
import ViewerPage from "../pages/ViewerPage.vue";

const routes = [
  {
    path: "/",
    name: "DiagramList",
    component: DiagramList,
    meta: { title: "Diagrams" },
  },
  {
    path: "/editor/:id",
    name: "Editor",
    component: EditorPage,
    meta: { title: "Editor" },
  },
  {
    path: "/viewer/:id",
    name: "Viewer",
    component: ViewerPage,
    meta: { title: "Viewer" },
  },
  // Catch-all redirect to home
  {
    path: "/:pathMatch(.*)*",
    redirect: "/",
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

// Update page title on route change
router.afterEach((to) => {
  document.title = `${to.meta.title || "SPASDACS"} - SPASDACS`;
});

export default router;
