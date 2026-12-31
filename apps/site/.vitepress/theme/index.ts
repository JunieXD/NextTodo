import { onContentUpdated } from "vitepress";
import DefaultTheme from "vitepress/theme-without-fonts";
import { defineComponent, h, onMounted, onUnmounted } from "vue";
import "./style.css";

/** Unfolds the answer the page's address leads to (fold-answers.ts); all of them where the browser's search of the page doesn't unfold
 * the one it finds, as before Chrome 102, Firefox 139 and Safari 26.2. */
function unfold() {
  const finds = "onbeforematch" in document.body;
  const asked = document.getElementById(decodeURIComponent(location.hash.slice(1)))?.closest("details");
  for (const answer of document.querySelectorAll<HTMLDetailsElement>("details.faq")) if (!finds || answer === asked) answer.open = true;
}

/** A link pressed to the answer the address leads to already, folded away since: no `hashchange` comes of it. */
const again = (e: MouseEvent) => {
  if ((e.target as Element).closest<HTMLAnchorElement>("a[href*='#']")?.hash === location.hash) unfold();
};

export default {
  extends: DefaultTheme,
  Layout: defineComponent({
    setup() {
      onContentUpdated(unfold);
      onMounted(() => {
        window.addEventListener("hashchange", unfold);
        window.addEventListener("click", again);
      });
      onUnmounted(() => {
        window.removeEventListener("hashchange", unfold);
        window.removeEventListener("click", again);
      });
      return () => h(DefaultTheme.Layout);
    },
  }),
};
