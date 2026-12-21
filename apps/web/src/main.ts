import { OpenPrompterApp } from "./app.js";
import "./styles.css";

const root = document.getElementById("app");
if (root) {
  const app = new OpenPrompterApp(root);
  void app.start();
}
