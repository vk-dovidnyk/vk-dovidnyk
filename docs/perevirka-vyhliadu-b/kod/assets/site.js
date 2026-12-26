// Кнопка «Меню» на телефоні. Без скрипта меню просто відкрите.
(() => {
  const button = document.querySelector(".menu-toggle"), menu = document.getElementById("menu");
  if (!button || !menu) return;
  const set = (open) => { menu.classList.toggle("open", open); button.setAttribute("aria-expanded", String(open)); };
  button.addEventListener("click", () => set(!menu.classList.contains("open")));
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.classList.contains("open")) { set(false); button.focus(); } });
})();
