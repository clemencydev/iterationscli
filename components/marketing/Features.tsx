import Image from "next/image"

type Feature = { title: string; text: string; image: string; alt: string }

// The pictures are the app itself, showing a small made-up game.
const FEATURES: Feature[] = [
  {
    title: "Map the features",
    text: "Lay out what the game needs and what has to come first. Each feature shows whether it is ready, blocked or done, worked out from its tickets and the assets it is still missing.",
    image: "/features/feature-map.webp",
    alt: "A map of six game features joined by arrows, with a list of what can be built now",
  },
  {
    title: "Block out a level",
    text: "Put a level together from simple shapes and your own models, next to a figure the size of your player. Export it as a .glb or as JSON for your engine.",
    image: "/features/scene.webp",
    alt: "A courtyard with walls, pillars, crates and a watchtower in the scene builder",
  },
  {
    title: "Look at the models",
    text: "Turn a model around, play its animations, and check its triangles and materials. Pin a comment to the exact spot that needs work.",
    image: "/features/model.webp",
    alt: "A watchtower in the model viewer, with its triangle and material counts",
  },
  {
    title: "Play the sprites",
    text: "Run a sprite sheet frame by frame, name its clips and export them for your engine. Textures get a check for seams, and sounds a check for loops that click.",
    image: "/features/sprite.webp",
    alt: "A hopping slime playing in the sprite viewer above its sheet of eight frames",
  },
  {
    title: "Keep the numbers in tables",
    text: "Keep health, damage and costs in tables with formulas. Fill a column along a curve, compare columns on a chart, and export JSON or CSV for the game to read.",
    image: "/features/balance.webp",
    alt: "A table of player levels with health, damage and oil drawn as lines below it",
  },
  {
    title: "Work from the terminal",
    text: "The map, the board, levels and tables all have commands. Ask what is ready to build next, add a ticket or put a ramp in a level without leaving the keyboard.",
    image: "/features/terminal.webp",
    alt: "The terminal listing features that are ready and blocked, beside the feature map",
  },
]

const MORE = [
  {
    title: "Playtest clips",
    text: "Comment on a recording, then turn the comment into a ticket with that frame attached.",
  },
  {
    title: "Sound groups",
    text: "Put footsteps together and hear them the way a game plays them: picked at random, pitch and volume shifted.",
  },
  {
    title: "Your project folder",
    text: "Link it in Chrome or Edge and its assets show up here. Files are only read, never changed.",
  },
]

function Features() {
  return (
    <div
      id="#features"
      className="border-y border-white/10 bg-black py-24 text-white"
    >
      <div className="mx-auto max-w-6xl px-6">
        <h2 className="mb-16 text-center text-3xl font-semibold">
          Plan the game before you build it
        </h2>
        <div className="space-y-20">
          {FEATURES.map((feature, i) => (
            <section
              key={feature.title}
              className={`grid items-center gap-8 md:gap-12 ${
                i % 2 ? "md:grid-cols-[5fr_8fr]" : "md:grid-cols-[8fr_5fr]"
              }`}
            >
              <Image
                src={feature.image}
                alt={feature.alt}
                width={1800}
                height={1016}
                sizes="(min-width: 768px) 60vw, 100vw"
                className={`h-auto w-full border border-white/10 ${i % 2 ? "md:order-2" : ""}`}
              />
              <div>
                <h3 className="mb-4 text-2xl font-bold">{feature.title}</h3>
                <p className="leading-relaxed text-white/70">{feature.text}</p>
              </div>
            </section>
          ))}
        </div>
        <div className="mt-20 grid gap-8 border-t border-white/10 pt-10 md:grid-cols-3">
          {MORE.map((item) => (
            <div key={item.title}>
              <h3 className="mb-2 font-bold">{item.title}</h3>
              <p className="text-sm leading-relaxed text-white/70">
                {item.text}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default Features
