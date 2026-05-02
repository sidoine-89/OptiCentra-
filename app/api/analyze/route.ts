import { NextRequest, NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";

function matchField(text: string, label: string) {
  const regex = new RegExp(`${label}\\s*:?\\s*([$0-9,\\.%-]+)`, "i");
  return text.match(regex)?.[1] || "Not found";
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "No PDF file received." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await getDocumentProxy(new Uint8Array(arrayBuffer));
    const { text } = await extractText(pdf, { mergePages: true });

    return NextResponse.json({
      extractedText: `Loan Estimate Preview

File received: ${file.name}

Loan Amount: ${matchField(text, "Loan Amount")}
Interest Rate: ${matchField(text, "Interest Rate")}
Monthly Payment: ${
        matchField(text, "Monthly Principal & Interest") !== "Not found"
          ? matchField(text, "Monthly Principal & Interest")
          : matchField(text, "Monthly Payment")
      }
APR: ${matchField(text, "APR")}
Cash to Close: ${
        matchField(text, "Estimated Cash to Close") !== "Not found"
          ? matchField(text, "Estimated Cash to Close")
          : matchField(text, "Cash to Close")
      }`,
    });
  } catch (error) {
    console.error("API analyze error:", error);

    return NextResponse.json(
      { error: "Failed to analyze PDF." },
      { status: 500 }
    );
  }
}