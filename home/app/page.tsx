import Image from "next/image";
import {
  faculty,
  navItems,
  notices,
  research,
  showcases,
  teachingPlatforms,
} from "./portal-config";

export default function Home() {
  return (
    <main className="portal-shell">
      <div className="utility-bar">
        <div>
          <span>未来涌现教学科研团队</span>
          <span>Future Emergence</span>
        </div>
        <div>
          <a href="#teaching-platform">平台矩阵</a>
          <a href="#contact">联系团队</a>
        </div>
      </div>

      <header className="portal-header" id="top">
        <a className="portal-brand" href="#top" aria-label="回到首页">
          <span aria-hidden="true">FE</span>
          <div>
            <strong>未来涌现</strong>
            <small>智能创作与教学平台团队</small>
          </div>
        </a>
        <nav className="main-nav" aria-label="门户栏目导航">
          {navItems.map((item) => (
            <a key={item.href} href={item.href}>
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <section className="portal-hero" aria-label="团队门户横幅">
        <Image
          alt=""
          aria-hidden="true"
          className="hero-image"
          fill
          unoptimized
          priority
          sizes="100vw"
          src="/future-emergence-hero.png"
        />
        <div className="hero-shade" />
        <div className="hero-content">
          <span>TEACHING · RESEARCH · PLATFORM</span>
          <h1>未来涌现团队门户</h1>
          <p>
            聚焦智能创作、教学实验、知识图谱与游戏案例，为课程、项目和团队协作提供统一入口。
          </p>
        </div>
      </section>

      <section className="notice-strip" aria-label="通知公告">
        <strong>通知公告</strong>
        <div>
          {notices.map((notice) => (
            <a href="#teaching-platform" key={notice}>
              {notice}
            </a>
          ))}
        </div>
      </section>

      <section className="portal-grid" id="overview">
        <article className="news-panel">
          <div className="section-title">
            <span>NEWS</span>
            <h2>团队动态</h2>
          </div>
          <ul>
            <li>
              <time>2026-07-15</time>
              <a href="#teaching-platform">平台矩阵已接入网页、小程序、知识图谱、Agent Workflow 与马里奥 Demo</a>
            </li>
            <li>
              <time>2026-07-15</time>
              <a href="#research">平台建设将围绕网页创作、小程序原型、知识案例与游戏素材复刻展开</a>
            </li>
            <li>
              <time>2026-07-15</time>
              <a href="#achievements">马里奥经典关卡 Prompt 候选已纳入成果展示</a>
            </li>
          </ul>
        </article>

        <aside className="quick-panel">
          <div className="section-title">
            <span>SERVICES</span>
            <h2>快捷服务</h2>
          </div>
          <a href="#teaching-platform">教学平台入口</a>
          <a href="#achievements">知识案例展示</a>
          <a href="#achievements">马里奥 Demo</a>
          <a href="#faculty">师资团队信息</a>
          <a href="#research">科研项目方向</a>
        </aside>
      </section>

      <section className="content-section" id="faculty">
        <div className="section-title">
          <span>FACULTY</span>
          <h2>师资团队</h2>
        </div>
        <div className="faculty-list">
          {faculty.map((member) => (
            <article key={member.name}>
              <strong>{member.name}</strong>
              <span>{member.field}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="content-section teaching-section" id="teaching-platform">
        <div className="section-title">
          <span>TEACHING PLATFORM</span>
          <h2>平台矩阵</h2>
        </div>
        <div className="teaching-grid">
          {teachingPlatforms.map((platform) => (
            <article className="teaching-card" key={platform.meta}>
              <small>{platform.subtitle}</small>
              <h3>{platform.title}</h3>
              <p>{platform.summary}</p>
              <div>
                <span>{platform.meta}</span>
                <a href={platform.href}>
                  进入平台
                </a>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="content-section" id="research">
        <div className="section-title">
          <span>RESEARCH</span>
          <h2>科研项目</h2>
        </div>
        <div className="research-list">
          {research.map((item, index) => (
            <p key={item}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              {item}
            </p>
          ))}
        </div>
      </section>

      <section className="content-section split-section" id="achievements">
        <div>
          <div className="section-title">
            <span>ACHIEVEMENTS</span>
            <h2>成果展示</h2>
          </div>
          <p>
            当前成果已从单一平台入口扩展为一组可访问作品：教学工作台、知识图谱、知识案例工作流和素材复刻游戏 Demo。
          </p>
          <div className="showcase-grid">
            {showcases.map((item) => (
              <a className="showcase-card" href={item.href} key={item.title}>
                <strong>{item.title}</strong>
                <span>{item.detail}</span>
                <em>打开展示 →</em>
              </a>
            ))}
          </div>
        </div>
        <div id="contact">
          <div className="section-title">
            <span>CONTACT</span>
            <h2>联系我们</h2>
          </div>
          <p>平台部署、课程共建与项目合作可通过团队统一入口继续补充联系方式。</p>
        </div>
      </section>
    </main>
  );
}
