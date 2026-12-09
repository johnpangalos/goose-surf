const list = document.getElementById("todos");
const count = document.getElementById("count");
const add = (todo) => {
  const item = document.createElement("li");
  item.textContent = todo.title;
  list.append(item);
  count.textContent = list.children.length + " todos";
};
fetch("/api/todos")
  .then((response) => response.json())
  .then((todos) => todos.forEach(add));
document.getElementById("new-todo").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.getElementById("title");
  const response = await fetch("/api/todos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: input.value }),
  });
  add(await response.json());
  input.value = "";
});
