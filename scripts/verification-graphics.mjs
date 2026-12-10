// The hardware option requires a local Vulkan render device; CI uses SwiftShader.
export const graphicsArgs = process.env.DD86_NATIVE_GPU === "1"
  ? ["--use-angle=vulkan", "--enable-features=Vulkan", "--disable-vulkan-surface", "--ozone-platform=headless"]
  : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
